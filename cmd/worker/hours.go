package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"html"
	"io"
	"log"
	"net/http"
	"regexp"
	"strings"
	"time"

	db "github.com/oscusm/PingMyNest/internal/db"
	"github.com/oscusm/PingMyNest/internal/hours"
	"github.com/oscusm/PingMyNest/internal/notify"
)

// catchUp is how late a morning note may still go out, e.g. after the
// worker was down at 6 AM. Past that, the day is skipped.
const catchUp = 3 * time.Hour

// runHoursDigests checks once a minute for students whose send time has
// come and sends each one note about today's hours.
func runHoursDigests(ctx context.Context, queries *db.Queries, sender *notify.EmailSender, push *notify.PushSender) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		sendDueDigests(ctx, queries, sender, push, time.Now())
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func sendDueDigests(ctx context.Context, queries *db.Queries, sender *notify.EmailSender, push *notify.PushSender, now time.Time) {
	today := hours.DateOf(now)
	clock := hours.ClockAt(now)
	earliest := clock - hours.Clock(catchUp/time.Minute)
	if earliest < 0 {
		earliest = 0
	}
	due, err := queries.ClaimDueHoursSubscriptions(ctx, db.ClaimDueHoursSubscriptionsParams{
		Today: hours.PgDate(today), NowClock: hours.PgTime(clock), EarliestClock: hours.PgTime(earliest),
	})
	if err != nil {
		log.Println("hours digests:", err)
		return
	}
	if len(due) == 0 {
		return
	}
	data, err := hours.Load(ctx, queries, today, today)
	if err != nil {
		// the rows are already claimed for today; a DB hiccup costs one morning
		log.Println("hours digests: loading hours:", err)
		return
	}

	sent, skipped := 0, 0
	for _, sub := range due {
		lines := data.DigestLines(sub.PlaceIds, today)
		if len(lines) == 0 || (sub.Mode == "changes" && !hours.AnyUnusual(lines)) {
			skipped++
			continue
		}
		ok := false
		if sub.ByEmail {
			err := sender.SendHoursEmail(notify.HoursEmail{
				To: sub.Email, DayLabel: hours.DayLabel(today), Lines: lines, UnsubscribeToken: sub.UnsubscribeToken,
			})
			if err != nil {
				log.Printf("hours email to user %d: %v", sub.UserID, err)
			} else {
				ok = true
			}
		}
		if sub.ByPush {
			n, err := push.SendToUser(ctx, queries, sub.UserID, notify.PushMessage{
				Title: notify.HoursSubject(lines), Body: notify.HoursBody(lines), URL: "/open", Tag: "hours",
			})
			if err != nil {
				log.Printf("hours push to user %d: %v", sub.UserID, err)
			}
			ok = ok || n > 0
		}
		if ok {
			sent++
			if err := queries.MarkHoursEmailSent(ctx, sub.UserID); err != nil {
				log.Println("hours digests: marking sent:", err)
			}
		}
	}
	log.Printf("hours digests: %d due, %d sent, %d had nothing unusual", len(due), sent, skipped)
}

// ---------- official pages ----------

// watchHoursSources re-reads Campus Rec's hours pages every few hours and
// emails the admins when one changes, so the hours here get updated. Two
// small requests to usm.edu, four times a day.
func watchHoursSources(ctx context.Context, queries *db.Queries, sender *notify.EmailSender, admins []string, userAgent string) {
	client := &http.Client{Timeout: 20 * time.Second}
	for {
		checkHoursSources(ctx, queries, sender, admins, client, userAgent)
		select {
		case <-ctx.Done():
			return
		case <-time.After(6 * time.Hour):
		}
	}
}

func checkHoursSources(ctx context.Context, queries *db.Queries, sender *notify.EmailSender, admins []string, client *http.Client, userAgent string) {
	sources, err := queries.ListHoursSources(ctx)
	if err != nil {
		log.Println("hours sources:", err)
		return
	}
	for _, src := range sources {
		hash, err := fetchContentHash(ctx, client, src.Url, userAgent)
		errText := ""
		if err != nil {
			errText = err.Error()
			log.Printf("hours source %s: %v", src.Label, err)
		}
		if err := queries.RecordHoursSourceCheck(ctx, db.RecordHoursSourceCheckParams{Url: src.Url, Hash: hash, Error: errText}); err != nil {
			log.Println("hours sources: recording:", err)
			continue
		}
		// first sighting just records a baseline
		if hash == "" || src.Hash == "" || hash == src.Hash {
			continue
		}
		log.Printf("hours source changed: %s", src.Label)
		for _, to := range admins {
			if err := sender.SendSourceChangedEmail(to, src.Label, src.Url); err != nil {
				log.Printf("hours source email: %v", err)
			}
		}
	}
}

var (
	scriptRe = regexp.MustCompile(`(?is)<(script|style|noscript)\b.*?</(script|style|noscript)>`)
	imgSrcRe = regexp.MustCompile(`(?i)<img\b[^>]*\bsrc="([^"]+)"`)
	linkRe   = regexp.MustCompile(`(?i)<a\b[^>]*\bhref="([^"]+\.pdf)"`)
	tagRe    = regexp.MustCompile(`(?s)<[^>]+>`)
	spaceRe  = regexp.MustCompile(`\s+`)
)

// fetchContentHash hashes the part of a usm.edu page that holds the hours:
// its main text plus the schedule images and PDFs it links (Campus Rec posts
// hours as a picture). Menus, footers and "Last Updated" are left out so
// unrelated site changes don't raise an alarm.
func fetchContentHash(ctx context.Context, client *http.Client, pageURL, userAgent string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, pageURL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", userAgent)
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return "", err
	}
	content := mainContent(string(body))
	if strings.TrimSpace(content) == "" {
		return "", fmt.Errorf("no page content found")
	}
	sum := sha256.Sum256([]byte(content))
	return hex.EncodeToString(sum[:]), nil
}

// mainContent cuts a usm.edu page down to its "Page Content" region, then
// keeps the visible text and the image and PDF links in it.
func mainContent(page string) string {
	if i := strings.Index(page, "Page Content"); i >= 0 {
		page = page[i:]
	}
	for _, end := range []string{"Program Schedules", "Contact Us", "<footer"} {
		if i := strings.Index(page, end); i > 0 {
			page = page[:i]
			break
		}
	}
	page = scriptRe.ReplaceAllString(page, " ")
	var b strings.Builder
	for _, m := range imgSrcRe.FindAllStringSubmatch(page, -1) {
		b.WriteString("img:" + m[1] + "\n")
	}
	for _, m := range linkRe.FindAllStringSubmatch(page, -1) {
		b.WriteString("pdf:" + m[1] + "\n")
	}
	text := html.UnescapeString(tagRe.ReplaceAllString(page, " "))
	b.WriteString(strings.TrimSpace(spaceRe.ReplaceAllString(text, " ")))
	return b.String()
}
