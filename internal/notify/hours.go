package notify

import (
	"fmt"
	"html"
	"net/url"
	"strings"
)

// HoursLine is one place in the morning hours email.
type HoursLine struct {
	Name    string
	Hours   string // "6 AM – 10:30 PM", "Closed"
	Usual   string // the regular hours, shown when Unusual
	Note    string // "Winter break"
	Unusual bool
}

// HoursEmail is a student's morning note about today's campus hours.
type HoursEmail struct {
	To       string
	DayLabel string // "Monday, Dec 21"
	Lines    []HoursLine
	// Token for the one-click unsubscribe link (no sign-in needed).
	UnsubscribeToken string
}

// HoursSubject is the subject line, shared with the push notification title.
func HoursSubject(lines []HoursLine) string {
	var odd []string
	for _, l := range lines {
		if l.Unusual {
			odd = append(odd, l.Name+" "+strings.ToLower(shortHours(l.Hours)))
		}
	}
	switch {
	case len(odd) == 1:
		return "Heads up: " + odd[0] + " today"
	case len(odd) > 1:
		return fmt.Sprintf("Heads up: unusual hours today at %d places", len(odd))
	}
	return "Campus hours today"
}

func shortHours(h string) string {
	if h == "Closed" {
		return "closed"
	}
	return "open " + h
}

// HoursBody is the plain one-place-per-line text, also used for push.
func HoursBody(lines []HoursLine) string {
	var b strings.Builder
	for i, l := range lines {
		if i > 0 {
			b.WriteString("\n")
		}
		b.WriteString(l.Name + ": " + l.Hours)
		if l.Unusual && l.Note != "" {
			b.WriteString(" (" + l.Note + ")")
		}
	}
	return b.String()
}

func (s *EmailSender) SendHoursEmail(m HoursEmail) error {
	page := s.FrontendURL + "/open"
	manage := s.FrontendURL + "/open#alerts"
	unsubPage := s.FrontendURL + "/hours/unsubscribe?token=" + url.QueryEscape(m.UnsubscribeToken)
	// the one-click POST goes straight to the API through the site's /api proxy
	unsubPost := s.FrontendURL + "/api/hours/unsubscribe?token=" + url.QueryEscape(m.UnsubscribeToken)

	e := html.EscapeString
	var rows strings.Builder
	for _, l := range m.Lines {
		color := "#0a0a0a"
		if l.Hours == "Closed" {
			color = "#b42318"
		}
		extra := ""
		if l.Unusual {
			var bits []string
			if l.Note != "" {
				bits = append(bits, e(l.Note))
			}
			if l.Usual != "" && l.Usual != "No hours posted" {
				bits = append(bits, "usually "+e(l.Usual))
			}
			if len(bits) > 0 {
				extra = `<br><span style="font-size:13px;color:#8a6100">` + strings.Join(bits, " &middot; ") + `</span>`
			}
		}
		rows.WriteString(fmt.Sprintf(
			`<tr><td style="padding:10px 0;border-top:1px solid #e4e4e7;font-weight:bold;color:#0a0a0a;vertical-align:top">%s</td>`+
				`<td style="padding:10px 0 10px 16px;border-top:1px solid #e4e4e7;text-align:right;color:%s;vertical-align:top">%s%s</td></tr>`,
			e(l.Name), color, e(l.Hours), extra))
	}

	body := fmt.Sprintf(`<div style="font-family:Arial,sans-serif;max-width:520px">
<p style="margin:0 0 4px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#8a6100;font-weight:bold">Campus hours</p>
<h1 style="margin:0 0 16px;font-size:26px;color:#0a0a0a">%s</h1>
<table style="width:100%%;border-collapse:collapse;font-size:15px">%s</table>
<p style="margin:20px 0 24px"><a href="%s" style="background:#ffc72c;color:#0a0a0a;padding:12px 20px;border-radius:4px;font-weight:bold;text-decoration:none;display:inline-block">See what's open now</a></p>
<p style="margin:0;font-size:12px;color:#5b5b66">Hours come from Campus Recreation and Eagle Dining's posted schedules and can change without notice. Student-made, not affiliated with USM.<br>
<a href="%s" style="color:#5b5b66">Change what you get</a> &middot; <a href="%s" style="color:#5b5b66">Unsubscribe</a></p>
</div>`, e(m.DayLabel), rows.String(), e(page), e(manage), e(unsubPage))

	plain := fmt.Sprintf("Campus hours for %s\n\n%s\n\nWhat's open now: %s\n\nChange what you get: %s\nUnsubscribe: %s\n",
		m.DayLabel, HoursBody(m.Lines), page, manage, unsubPage)

	return s.send(resendEmail{
		From:    s.AlertsFrom,
		To:      []string{m.To},
		Subject: HoursSubject(m.Lines),
		HTML:    body,
		Text:    plain,
		Tags:    []tag{{Name: "type", Value: "campus-hours"}},
		Headers: map[string]string{
			"List-Unsubscribe":      "<" + unsubPost + ">",
			"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
		},
	})
}

// SendSourceChangedEmail tells an admin an official hours page changed.
func (s *EmailSender) SendSourceChangedEmail(to, label, pageURL string) error {
	admin := s.FrontendURL + "/admin?tab=hours"
	e := html.EscapeString
	return s.send(resendEmail{
		From:    s.AlertsFrom,
		To:      []string{to},
		Subject: "Hours page changed: " + label,
		HTML: fmt.Sprintf(`<p><strong>%s</strong> changed since the last check: <a href="%s">%s</a></p>`+
			`<p>If the hours changed, update them in the <a href="%s">admin panel</a>, then mark the page reviewed.</p>`,
			e(label), e(pageURL), e(pageURL), e(admin)),
		Text: fmt.Sprintf("%s changed since the last check: %s\n\nIf the hours changed, update them at %s and mark the page reviewed.\n", label, pageURL, admin),
		Tags: []tag{{Name: "type", Value: "hours-source"}},
	})
}
