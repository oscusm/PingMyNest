package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	db "github.com/oscusm/PingMyNest/internal/db"
	"github.com/oscusm/PingMyNest/internal/hours"
	"github.com/oscusm/PingMyNest/internal/notify"
)

// ---------- shared JSON shapes ----------

type windowJSON struct {
	Opens  string `json:"opens"`
	Closes string `json:"closes"`
	Label  string `json:"label"`
}

type dayJSON struct {
	Date         string       `json:"date"`
	Weekday      string       `json:"weekday"`
	Known        bool         `json:"known"`
	Closed       bool         `json:"closed"`
	Windows      []windowJSON `json:"windows"`
	Summary      string       `json:"summary"`
	Label        string       `json:"label"`
	Note         string       `json:"note"`
	Unusual      bool         `json:"unusual"`
	UsualSummary string       `json:"usual_summary"`
}

func toDayJSON(d hours.Day) dayJSON {
	ws := make([]windowJSON, len(d.Windows))
	for i, w := range d.Windows {
		ws[i] = windowJSON{Opens: w.Opens.String(), Closes: w.Closes.String(), Label: w.Label()}
	}
	return dayJSON{
		Date: d.Date.Format(time.DateOnly), Weekday: d.Date.Weekday().String(),
		Known: d.Known, Closed: d.Closed(), Windows: ws, Summary: d.Summary(), Label: d.Label,
		Note: d.Note(), Unusual: d.Unusual(), UsualSummary: d.UsualSummary(),
	}
}

type placeStatusJSON struct {
	Known       bool       `json:"known"`
	Open        bool       `json:"open"`
	ClosingSoon bool       `json:"closing_soon"`
	ChangeAt    *time.Time `json:"change_at"`
	Label       string     `json:"label"`
}

type boardPlace struct {
	ID        int32           `json:"id"`
	Slug      string          `json:"slug"`
	Name      string          `json:"name"`
	Category  string          `json:"category"`
	Location  string          `json:"location"`
	SourceURL string          `json:"source_url"`
	Status    placeStatusJSON `json:"status"`
	Today     dayJSON         `json:"today"`
	Week      []dayJSON       `json:"week"`
}

type boardJSON struct {
	GeneratedAt time.Time    `json:"generated_at"`
	Today       string       `json:"today"`
	Places      []boardPlace `json:"places"`
}

// statusLabel is "Closes 10:30 PM", "Opens Mon 6 AM", "Closed", or
// "No hours posted".
func statusLabel(st hours.Status, now time.Time) string {
	if !st.Known && !st.Open {
		return "No hours posted"
	}
	if st.Change.IsZero() {
		if st.Open {
			return "Open"
		}
		return "Closed"
	}
	when := hours.ClockAt(st.Change).Label()
	switch hours.DateOf(st.Change).Sub(hours.DateOf(now)) / (24 * time.Hour) {
	case 0:
	case 1:
		when = "tomorrow " + when
	default:
		when = st.Change.In(hours.Zone).Format("Mon") + " " + when
	}
	if st.Open {
		return "Closes " + when
	}
	return "Opens " + when
}

// ---------- cached board data ----------

// hoursCache keeps the loaded hours for a short while: the public page is
// polled every minute by every open tab, and the rows change a few times a
// semester. Admin writes clear it.
type hoursCache struct {
	mu      sync.Mutex
	data    hours.Data
	from    hours.Date
	loaded  time.Time
	queries *db.Queries
}

const hoursCacheTTL = 30 * time.Second

// get returns hours covering yesterday through a week out.
func (c *hoursCache) get(ctx context.Context, now time.Time) (hours.Data, hours.Date, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	from := hours.DateOf(now).AddDate(0, 0, -1)
	if !c.loaded.IsZero() && time.Since(c.loaded) < hoursCacheTTL && c.from.Equal(from) {
		return c.data, c.from, nil
	}
	data, err := hours.Load(ctx, c.queries, from, from.AddDate(0, 0, 9))
	if err != nil {
		return hours.Data{}, from, err
	}
	c.data, c.from, c.loaded = data, from, time.Now()
	return data, from, nil
}

func (c *hoursCache) clear() {
	c.mu.Lock()
	c.loaded = time.Time{}
	c.mu.Unlock()
}

// ---------- routes ----------

type hoursAPI struct {
	pool    *pgxpool.Pool
	queries *db.Queries
	sender  *notify.EmailSender
	push    *notify.PushSender
	cache   *hoursCache
}

func registerHoursRoutes(mux *http.ServeMux, auth, admin func(http.HandlerFunc) http.HandlerFunc, pool *pgxpool.Pool, queries *db.Queries, sender *notify.EmailSender, push *notify.PushSender) {
	h := &hoursAPI{pool: pool, queries: queries, sender: sender, push: push, cache: &hoursCache{queries: queries}}

	mux.HandleFunc("GET /hours", h.board)
	mux.HandleFunc("POST /hours/unsubscribe", h.unsubscribe)
	mux.HandleFunc("GET /hours/subscription", auth(h.getSubscription))
	mux.HandleFunc("PUT /hours/subscription", auth(h.putSubscription))
	mux.HandleFunc("DELETE /hours/subscription", auth(h.deleteSubscription))

	mux.HandleFunc("GET /push/key", h.pushKey)
	mux.HandleFunc("POST /push/subscribe", auth(h.pushSubscribe))
	mux.HandleFunc("POST /push/unsubscribe", auth(h.pushUnsubscribe))
	mux.HandleFunc("POST /push/test", auth(h.pushTest))

	mux.HandleFunc("GET /admin/hours", admin(h.adminHours))
	mux.HandleFunc("POST /admin/places", admin(h.adminCreatePlace))
	mux.HandleFunc("PUT /admin/places/{id}", admin(h.adminUpdatePlace))
	mux.HandleFunc("DELETE /admin/places/{id}", admin(h.adminDeletePlace))
	mux.HandleFunc("POST /admin/schedules", admin(h.adminCreateSchedule))
	mux.HandleFunc("PUT /admin/schedules/{id}", admin(h.adminUpdateSchedule))
	mux.HandleFunc("DELETE /admin/schedules/{id}", admin(h.adminDeleteSchedule))
	mux.HandleFunc("POST /admin/exceptions", admin(h.adminCreateException))
	mux.HandleFunc("DELETE /admin/exceptions/{id}", admin(h.adminDeleteException))
	mux.HandleFunc("POST /admin/hours-sources/reviewed", admin(h.adminSourceReviewed))
	mux.HandleFunc("POST /admin/hours/test-email", admin(h.adminTestEmail))
}

// ---------- public board ----------

func (h *hoursAPI) board(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	data, from, err := h.cache.get(r.Context(), now)
	if err != nil {
		log.Println("hours board:", err)
		writeError(w, http.StatusInternalServerError, "error loading hours")
		return
	}
	out := boardJSON{GeneratedAt: now.UTC(), Today: hours.DateOf(now).Format(time.DateOnly), Places: []boardPlace{}}
	for _, p := range data.Places {
		if !p.Active {
			continue
		}
		days := data.Days(p.ID, from, 9) // yesterday .. a week from tomorrow
		st := hours.StatusAt(now, days)
		var change *time.Time
		if !st.Change.IsZero() {
			c := st.Change.UTC()
			change = &c
		}
		week := make([]dayJSON, 7)
		for i := range week {
			week[i] = toDayJSON(days[i+1])
		}
		out.Places = append(out.Places, boardPlace{
			ID: p.ID, Slug: p.Slug, Name: p.Name, Category: p.Category, Location: p.Location, SourceURL: p.SourceUrl,
			Status: placeStatusJSON{
				Known: st.Known, Open: st.Open, ChangeAt: change, Label: statusLabel(st, now),
				ClosingSoon: st.Open && change != nil && change.Sub(now) <= time.Hour,
			},
			Today: week[0],
			Week:  week,
		})
	}
	w.Header().Set("Cache-Control", "public, max-age=30")
	writeJSON(w, http.StatusOK, out)
}

// ---------- student subscription ----------

type subscriptionJSON struct {
	Subscribed bool       `json:"subscribed"`
	Active     bool       `json:"active"`
	PlaceIDs   []int32    `json:"place_ids"`
	SendAt     string     `json:"send_at"`
	Mode       string     `json:"mode"`
	ByEmail    bool       `json:"by_email"`
	ByPush     bool       `json:"by_push"`
	LastSentAt *time.Time `json:"last_sent_at"`
	Devices    int        `json:"devices"`
}

func (h *hoursAPI) userID(r *http.Request) int32 {
	id, _ := r.Context().Value(userIDKey).(int32)
	return id
}

func (h *hoursAPI) getSubscription(w http.ResponseWriter, r *http.Request) {
	uid := h.userID(r)
	devices, err := h.queries.ListPushSubscriptions(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading devices")
		return
	}
	sub, err := h.queries.GetHoursSubscription(r.Context(), uid)
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, subscriptionJSON{PlaceIDs: []int32{}, SendAt: "06:00", Mode: "changes", ByEmail: true, Devices: len(devices)})
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading your alerts")
		return
	}
	writeJSON(w, http.StatusOK, toSubscriptionJSON(sub, len(devices)))
}

func toSubscriptionJSON(s db.HoursSubscription, devices int) subscriptionJSON {
	ids := s.PlaceIds
	if ids == nil {
		ids = []int32{}
	}
	return subscriptionJSON{
		Subscribed: true, Active: s.Active, PlaceIDs: ids, SendAt: hours.ClockOfPg(s.SendAt).String(), Mode: s.Mode,
		ByEmail: s.ByEmail, ByPush: s.ByPush, LastSentAt: timePtr(s.LastSentAt), Devices: devices,
	}
}

type subscriptionRequest struct {
	PlaceIDs []int32 `json:"place_ids"`
	SendAt   string  `json:"send_at"`
	Mode     string  `json:"mode"`
	ByEmail  bool    `json:"by_email"`
	ByPush   bool    `json:"by_push"`
	Active   *bool   `json:"active"`
}

func (h *hoursAPI) putSubscription(w http.ResponseWriter, r *http.Request) {
	var req subscriptionRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	sendAt, err := hours.ParseClock(req.SendAt)
	if err != nil {
		writeError(w, http.StatusBadRequest, "send_at must be a time like 06:00")
		return
	}
	if req.Mode != "changes" && req.Mode != "daily" {
		writeError(w, http.StatusBadRequest, "mode must be changes or daily")
		return
	}
	if !req.ByEmail && !req.ByPush {
		writeError(w, http.StatusBadRequest, "pick email, notifications, or both")
		return
	}
	places, err := h.queries.ListPlaces(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading places")
		return
	}
	var ids []int32
	for _, p := range places {
		if p.Active && slices.Contains(req.PlaceIDs, p.ID) {
			ids = append(ids, p.ID)
		}
	}
	if len(ids) == 0 {
		writeError(w, http.StatusBadRequest, "pick at least one place")
		return
	}
	active := true
	if req.Active != nil {
		active = *req.Active
	}
	token, err := randomToken()
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error saving your alerts")
		return
	}
	uid := h.userID(r)
	// on an existing row the token is kept (the upsert doesn't update it)
	sub, err := h.queries.UpsertHoursSubscription(r.Context(), db.UpsertHoursSubscriptionParams{
		UserID: uid, PlaceIds: ids, SendAt: hours.PgTime(sendAt), Mode: req.Mode,
		ByEmail: req.ByEmail, ByPush: req.ByPush, Active: active, UnsubscribeToken: token,
	})
	if err != nil {
		log.Println("hours subscription:", err)
		writeError(w, http.StatusInternalServerError, "error saving your alerts")
		return
	}
	devices, _ := h.queries.ListPushSubscriptions(r.Context(), uid)
	writeJSON(w, http.StatusOK, toSubscriptionJSON(sub, len(devices)))
}

func (h *hoursAPI) deleteSubscription(w http.ResponseWriter, r *http.Request) {
	if err := h.queries.DeleteHoursSubscription(r.Context(), h.userID(r)); err != nil {
		writeError(w, http.StatusInternalServerError, "error turning off your alerts")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "hours alerts off"})
}

// unsubscribe is the email's unsubscribe link: by token, no sign-in. Mail
// apps POST here directly (RFC 8058 one-click), so it is exempt from the
// CSRF header check; the token is the only credential and it can only turn
// alerts off.
func (h *hoursAPI) unsubscribe(w http.ResponseWriter, r *http.Request) {
	token := r.URL.Query().Get("token")
	if token == "" {
		var body struct {
			Token string `json:"token"`
		}
		_ = json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&body)
		token = body.Token
	}
	if len(token) < 32 || len(token) > 128 {
		writeError(w, http.StatusBadRequest, "invalid unsubscribe link")
		return
	}
	n, err := h.queries.UnsubscribeHoursByToken(r.Context(), token)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error unsubscribing")
		return
	}
	if n == 0 {
		writeError(w, http.StatusNotFound, "this unsubscribe link isn't valid anymore")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "unsubscribed from campus hours"})
}

func randomToken() (string, error) {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// ---------- push devices ----------

func (h *hoursAPI) pushKey(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"enabled": h.push.Enabled(), "public_key": h.push.PublicKey})
}

type pushSubscribeRequest struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

// pushHosts are the browser push services. The server POSTs to whatever
// endpoint is stored, so anything else is refused (no requests to arbitrary
// hosts on a student's say-so).
var pushHosts = []string{
	"fcm.googleapis.com", "android.googleapis.com", // Chrome, Edge on Android, Samsung
	"updates.push.services.mozilla.com", // Firefox
	"web.push.apple.com",                // Safari, iOS home-screen apps
	".notify.windows.com",               // Edge on Windows
}

func validPushEndpoint(raw string) bool {
	if len(raw) > 2048 {
		return false
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	for _, h := range pushHosts {
		if host == h || (strings.HasPrefix(h, ".") && strings.HasSuffix(host, h)) {
			return true
		}
	}
	return false
}

var pushKeyRe = regexp.MustCompile(`^[A-Za-z0-9_\-=+/]{8,200}$`)

func (h *hoursAPI) pushSubscribe(w http.ResponseWriter, r *http.Request) {
	if !h.push.Enabled() {
		writeError(w, http.StatusServiceUnavailable, "notifications aren't set up on this server")
		return
	}
	var req pushSubscribeRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if !validPushEndpoint(req.Endpoint) || !pushKeyRe.MatchString(req.Keys.P256dh) || !pushKeyRe.MatchString(req.Keys.Auth) {
		writeError(w, http.StatusBadRequest, "this browser's push subscription isn't supported")
		return
	}
	ua := r.UserAgent()
	if len(ua) > 300 {
		ua = ua[:300]
	}
	err := h.queries.UpsertPushSubscription(r.Context(), db.UpsertPushSubscriptionParams{
		UserID: h.userID(r), Endpoint: req.Endpoint, P256dh: req.Keys.P256dh, Auth: req.Keys.Auth, UserAgent: ua,
	})
	if err != nil {
		log.Println("push subscribe:", err)
		writeError(w, http.StatusInternalServerError, "error saving this device")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "notifications on for this device"})
}

func (h *hoursAPI) pushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Endpoint string `json:"endpoint"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&req); err != nil || req.Endpoint == "" {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	if _, err := h.queries.DeletePushSubscription(r.Context(), db.DeletePushSubscriptionParams{UserID: h.userID(r), Endpoint: req.Endpoint}); err != nil {
		writeError(w, http.StatusInternalServerError, "error removing this device")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "notifications off for this device"})
}

func (h *hoursAPI) pushTest(w http.ResponseWriter, r *http.Request) {
	n, err := h.push.SendToUser(r.Context(), h.queries, h.userID(r), notify.PushMessage{
		Title: "Ping My Nest", Body: "Notifications work. This is where your morning hours and seat alerts will show up.",
		URL: "/open", Tag: "test",
	})
	if err != nil {
		log.Println("push test:", err)
		writeError(w, http.StatusBadGateway, "the push service refused the notification")
		return
	}
	if n == 0 {
		writeError(w, http.StatusNotFound, "no devices have notifications on")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"message": "test notification sent", "devices": n})
}

// ---------- admin ----------

type adminScheduleJSON struct {
	ID       int32              `json:"id"`
	PlaceID  int32              `json:"place_id"`
	Label    string             `json:"label"`
	StartsOn string             `json:"starts_on"`
	EndsOn   string             `json:"ends_on"`
	Hours    []scheduleHourJSON `json:"hours"`
}

type scheduleHourJSON struct {
	Weekday int    `json:"weekday"`
	Opens   string `json:"opens"`
	Closes  string `json:"closes"`
}

type adminExceptionJSON struct {
	ID       int32  `json:"id"`
	PlaceID  int32  `json:"place_id"`
	StartsOn string `json:"starts_on"`
	EndsOn   string `json:"ends_on"`
	Closed   bool   `json:"closed"`
	Opens    string `json:"opens"`
	Closes   string `json:"closes"`
	Note     string `json:"note"`
}

type adminPlaceJSON struct {
	ID        int32  `json:"id"`
	Slug      string `json:"slug"`
	Name      string `json:"name"`
	Category  string `json:"category"`
	Location  string `json:"location"`
	SourceURL string `json:"source_url"`
	Sort      int32  `json:"sort"`
	Active    bool   `json:"active"`
}

type adminSourceJSON struct {
	URL        string     `json:"url"`
	Label      string     `json:"label"`
	CheckedAt  *time.Time `json:"checked_at"`
	ChangedAt  *time.Time `json:"changed_at"`
	ReviewedAt *time.Time `json:"reviewed_at"`
	Error      string     `json:"error"`
	NeedsLook  bool       `json:"needs_review"`
}

func (h *hoursAPI) adminHours(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	places, err := h.queries.ListPlaces(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading places")
		return
	}
	srows, err := h.queries.ListAllSchedules(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading schedules")
		return
	}
	ids := make([]int32, len(srows))
	for i, s := range srows {
		ids[i] = s.ID
	}
	hrows, err := h.queries.ListScheduleHours(ctx, ids)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading schedules")
		return
	}
	erows, err := h.queries.ListAllExceptions(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading exceptions")
		return
	}
	sources, err := h.queries.ListHoursSources(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading sources")
		return
	}
	subs, err := h.queries.HoursSubscriptionTotals(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading subscribers")
		return
	}
	devices, err := h.queries.PushSubscriptionTotals(ctx)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading devices")
		return
	}

	outPlaces := make([]adminPlaceJSON, len(places))
	for i, p := range places {
		outPlaces[i] = adminPlaceJSON{ID: p.ID, Slug: p.Slug, Name: p.Name, Category: p.Category, Location: p.Location, SourceURL: p.SourceUrl, Sort: p.Sort, Active: p.Active}
	}
	byID := map[int32]*adminScheduleJSON{}
	outScheds := make([]adminScheduleJSON, len(srows))
	for i, s := range srows {
		outScheds[i] = adminScheduleJSON{ID: s.ID, PlaceID: s.PlaceID, Label: s.Label,
			StartsOn: s.StartsOn.Time.Format(time.DateOnly), EndsOn: s.EndsOn.Time.Format(time.DateOnly), Hours: []scheduleHourJSON{}}
		byID[s.ID] = &outScheds[i]
	}
	for _, hr := range hrows {
		if s := byID[hr.ScheduleID]; s != nil {
			s.Hours = append(s.Hours, scheduleHourJSON{Weekday: int(hr.Weekday), Opens: hours.ClockOfPg(hr.OpensAt).String(), Closes: hours.ClockOfPg(hr.ClosesAt).String()})
		}
	}
	outExc := make([]adminExceptionJSON, len(erows))
	for i, e := range erows {
		x := adminExceptionJSON{ID: e.ID, PlaceID: e.PlaceID, StartsOn: e.StartsOn.Time.Format(time.DateOnly), EndsOn: e.EndsOn.Time.Format(time.DateOnly), Closed: e.Closed, Note: e.Note}
		if !e.Closed {
			x.Opens, x.Closes = hours.ClockOfPg(e.OpensAt).String(), hours.ClockOfPg(e.ClosesAt).String()
		}
		outExc[i] = x
	}
	outSources := make([]adminSourceJSON, len(sources))
	for i, s := range sources {
		outSources[i] = adminSourceJSON{URL: s.Url, Label: s.Label, CheckedAt: timePtr(s.CheckedAt), ChangedAt: timePtr(s.ChangedAt),
			ReviewedAt: timePtr(s.ReviewedAt), Error: s.Error,
			NeedsLook: s.ChangedAt.Valid && (!s.ReviewedAt.Valid || s.ReviewedAt.Time.Before(s.ChangedAt.Time))}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"places": outPlaces, "schedules": outScheds, "exceptions": outExc, "sources": outSources,
		"subscribers": map[string]int32{"active": subs.Active, "daily": subs.Daily, "changes": subs.Changes, "sent_today": subs.SentToday},
		"push":        map[string]any{"enabled": h.push.Enabled(), "devices": devices.Devices, "users": devices.Users},
	})
}

var slugRe = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

func (h *hoursAPI) decodePlace(w http.ResponseWriter, r *http.Request) (adminPlaceJSON, bool) {
	var p adminPlaceJSON
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&p); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return p, false
	}
	p.Name, p.Location, p.SourceURL = strings.TrimSpace(p.Name), strings.TrimSpace(p.Location), strings.TrimSpace(p.SourceURL)
	switch {
	case p.Name == "" || len(p.Name) > 80:
		writeError(w, http.StatusBadRequest, "name is required (80 characters at most)")
	case !slugRe.MatchString(p.Slug) || len(p.Slug) > 60:
		writeError(w, http.StatusBadRequest, "slug must be lowercase words joined by dashes")
	case p.Category != "rec" && p.Category != "dining":
		writeError(w, http.StatusBadRequest, "category must be rec or dining")
	case p.SourceURL != "" && !strings.HasPrefix(p.SourceURL, "https://"):
		writeError(w, http.StatusBadRequest, "source link must start with https://")
	default:
		return p, true
	}
	return p, false
}

func (h *hoursAPI) adminCreatePlace(w http.ResponseWriter, r *http.Request) {
	p, ok := h.decodePlace(w, r)
	if !ok {
		return
	}
	_, err := h.queries.CreatePlace(r.Context(), db.CreatePlaceParams{Slug: p.Slug, Name: p.Name, Category: p.Category, Location: p.Location, SourceUrl: p.SourceURL, Sort: p.Sort, Active: p.Active})
	if err != nil {
		writeError(w, http.StatusConflict, "couldn't add the place (is the slug taken?)")
		return
	}
	h.cache.clear()
	writeJSON(w, http.StatusCreated, map[string]string{"message": "added " + p.Name})
}

func (h *hoursAPI) adminUpdatePlace(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	p, ok := h.decodePlace(w, r)
	if !ok {
		return
	}
	n, err := h.queries.UpdatePlace(r.Context(), db.UpdatePlaceParams{ID: id, Slug: p.Slug, Name: p.Name, Category: p.Category, Location: p.Location, SourceUrl: p.SourceURL, Sort: p.Sort, Active: p.Active})
	if err != nil {
		writeError(w, http.StatusConflict, "couldn't save the place (is the slug taken?)")
		return
	}
	if n == 0 {
		writeError(w, http.StatusNotFound, "place not found")
		return
	}
	h.cache.clear()
	writeJSON(w, http.StatusOK, map[string]string{"message": "saved " + p.Name})
}

func (h *hoursAPI) adminDeletePlace(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	n, err := h.queries.DeletePlace(r.Context(), id)
	if err != nil || n == 0 {
		writeError(w, http.StatusNotFound, "place not found")
		return
	}
	h.cache.clear()
	writeJSON(w, http.StatusOK, map[string]string{"message": "place deleted with its hours"})
}

type scheduleRequest struct {
	PlaceID  int32              `json:"place_id"`
	Label    string             `json:"label"`
	StartsOn string             `json:"starts_on"`
	EndsOn   string             `json:"ends_on"`
	Hours    []scheduleHourJSON `json:"hours"`
}

type parsedHour struct {
	weekday int16
	opens   hours.Clock
	closes  hours.Clock
}

// dateRange reads starts_on/ends_on; ranges over a year are refused as typos.
func dateRange(start, end string) (hours.Date, hours.Date, string) {
	s, err := hours.ParseDate(start)
	if err != nil {
		return s, s, "starts_on must be a date like 2027-01-19"
	}
	e, err := hours.ParseDate(end)
	if err != nil {
		return s, s, "ends_on must be a date like 2027-05-08"
	}
	if e.Before(s) {
		return s, e, "the end date is before the start date"
	}
	if e.Sub(s) > 400*24*time.Hour {
		return s, e, "that range is over a year; check the dates"
	}
	return s, e, ""
}

func (h *hoursAPI) decodeSchedule(w http.ResponseWriter, r *http.Request) (scheduleRequest, hours.Date, hours.Date, []parsedHour, bool) {
	var req scheduleRequest
	var start, end hours.Date
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return req, start, end, nil, false
	}
	req.Label = strings.TrimSpace(req.Label)
	if len(req.Label) > 80 {
		writeError(w, http.StatusBadRequest, "label is 80 characters at most")
		return req, start, end, nil, false
	}
	start, end, msg := dateRange(req.StartsOn, req.EndsOn)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return req, start, end, nil, false
	}
	if len(req.Hours) > 7*6 {
		writeError(w, http.StatusBadRequest, "too many opening windows")
		return req, start, end, nil, false
	}
	parsed := make([]parsedHour, 0, len(req.Hours))
	for _, hr := range req.Hours {
		o, err1 := hours.ParseClock(hr.Opens)
		c, err2 := hours.ParseClock(hr.Closes)
		if hr.Weekday < 0 || hr.Weekday > 6 || err1 != nil || err2 != nil {
			writeError(w, http.StatusBadRequest, "each window needs a weekday 0-6 and times like 06:00")
			return req, start, end, nil, false
		}
		parsed = append(parsed, parsedHour{weekday: int16(hr.Weekday), opens: o, closes: c})
	}
	return req, start, end, parsed, true
}

// withTx runs fn in one transaction, so a schedule and its windows change together.
func (h *hoursAPI) withTx(ctx context.Context, fn func(q *db.Queries) error) error {
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := fn(h.queries.WithTx(tx)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func insertHours(ctx context.Context, q *db.Queries, scheduleID int32, hs []parsedHour) error {
	for _, hr := range hs {
		if err := q.InsertScheduleHour(ctx, db.InsertScheduleHourParams{ScheduleID: scheduleID, Weekday: hr.weekday, OpensAt: hours.PgTime(hr.opens), ClosesAt: hours.PgTime(hr.closes)}); err != nil {
			return err
		}
	}
	return nil
}

func (h *hoursAPI) adminCreateSchedule(w http.ResponseWriter, r *http.Request) {
	req, start, end, hs, ok := h.decodeSchedule(w, r)
	if !ok {
		return
	}
	err := h.withTx(r.Context(), func(q *db.Queries) error {
		s, err := q.CreateSchedule(r.Context(), db.CreateScheduleParams{PlaceID: req.PlaceID, Label: req.Label, StartsOn: hours.PgDate(start), EndsOn: hours.PgDate(end)})
		if err != nil {
			return err
		}
		return insertHours(r.Context(), q, s.ID, hs)
	})
	if err != nil {
		log.Println("create schedule:", err)
		writeError(w, http.StatusBadRequest, "couldn't save the schedule (does the place exist?)")
		return
	}
	h.cache.clear()
	writeJSON(w, http.StatusCreated, map[string]string{"message": "schedule saved"})
}

func (h *hoursAPI) adminUpdateSchedule(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	req, start, end, hs, ok := h.decodeSchedule(w, r)
	if !ok {
		return
	}
	notFound := errors.New("not found")
	err := h.withTx(r.Context(), func(q *db.Queries) error {
		n, err := q.UpdateSchedule(r.Context(), db.UpdateScheduleParams{ID: id, Label: req.Label, StartsOn: hours.PgDate(start), EndsOn: hours.PgDate(end)})
		if err != nil {
			return err
		}
		if n == 0 {
			return notFound
		}
		if err := q.DeleteScheduleHours(r.Context(), id); err != nil {
			return err
		}
		return insertHours(r.Context(), q, id, hs)
	})
	if errors.Is(err, notFound) {
		writeError(w, http.StatusNotFound, "schedule not found")
		return
	}
	if err != nil {
		log.Println("update schedule:", err)
		writeError(w, http.StatusInternalServerError, "couldn't save the schedule")
		return
	}
	h.cache.clear()
	writeJSON(w, http.StatusOK, map[string]string{"message": "schedule saved"})
}

func (h *hoursAPI) adminDeleteSchedule(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	n, err := h.queries.DeleteSchedule(r.Context(), id)
	if err != nil || n == 0 {
		writeError(w, http.StatusNotFound, "schedule not found")
		return
	}
	h.cache.clear()
	writeJSON(w, http.StatusOK, map[string]string{"message": "schedule deleted"})
}

func (h *hoursAPI) adminCreateException(w http.ResponseWriter, r *http.Request) {
	var req adminExceptionJSON
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	start, end, msg := dateRange(req.StartsOn, req.EndsOn)
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	req.Note = strings.TrimSpace(req.Note)
	if len(req.Note) > 120 {
		writeError(w, http.StatusBadRequest, "note is 120 characters at most")
		return
	}
	params := db.CreateExceptionParams{PlaceID: req.PlaceID, StartsOn: hours.PgDate(start), EndsOn: hours.PgDate(end), Closed: req.Closed, Note: req.Note}
	if !req.Closed {
		o, err1 := hours.ParseClock(req.Opens)
		c, err2 := hours.ParseClock(req.Closes)
		if err1 != nil || err2 != nil {
			writeError(w, http.StatusBadRequest, "special hours need opening and closing times like 09:00")
			return
		}
		params.OpensAt, params.ClosesAt = hours.PgTime(o), hours.PgTime(c)
	}
	if _, err := h.queries.CreateException(r.Context(), params); err != nil {
		log.Println("create exception:", err)
		writeError(w, http.StatusBadRequest, "couldn't save the exception (does the place exist?)")
		return
	}
	h.cache.clear()
	writeJSON(w, http.StatusCreated, map[string]string{"message": "exception saved"})
}

func (h *hoursAPI) adminDeleteException(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	n, err := h.queries.DeleteException(r.Context(), id)
	if err != nil || n == 0 {
		writeError(w, http.StatusNotFound, "exception not found")
		return
	}
	h.cache.clear()
	writeJSON(w, http.StatusOK, map[string]string{"message": "exception deleted"})
}

func (h *hoursAPI) adminSourceReviewed(w http.ResponseWriter, r *http.Request) {
	var req struct {
		URL string `json:"url"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request body")
		return
	}
	n, err := h.queries.MarkHoursSourceReviewed(r.Context(), req.URL)
	if err != nil || n == 0 {
		writeError(w, http.StatusNotFound, "source not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"message": "marked reviewed"})
}

// adminTestEmail sends today's note for every active place to the admin,
// by email and to their devices.
func (h *hoursAPI) adminTestEmail(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	h.cache.clear()
	data, _, err := h.cache.get(r.Context(), now)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "error loading hours")
		return
	}
	var ids []int32
	for _, p := range data.Places {
		ids = append(ids, p.ID)
	}
	today := hours.DateOf(now)
	lines := data.DigestLines(ids, today)
	if len(lines) == 0 {
		writeError(w, http.StatusBadRequest, "no place has hours entered for today yet")
		return
	}
	err = h.sender.SendHoursEmail(notify.HoursEmail{
		To: emailFromContext(r), DayLabel: hours.DayLabel(today) + " (test)", Lines: lines,
		UnsubscribeToken: strings.Repeat("0", 48), // not a real subscription
	})
	if err != nil {
		log.Println("hours test email:", err)
		writeError(w, http.StatusBadGateway, "email provider refused: "+err.Error())
		return
	}
	devices, _ := h.push.SendToUser(r.Context(), h.queries, h.userID(r), notify.PushMessage{
		Title: notify.HoursSubject(lines), Body: notify.HoursBody(lines), URL: "/open", Tag: "hours",
	})
	writeJSON(w, http.StatusOK, map[string]any{"message": "test hours email sent to " + emailFromContext(r), "devices": devices})
}
