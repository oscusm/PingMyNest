package main

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	db "github.com/oscusm/PingMyNest/internal/db"
)

// The site notice is one admin-written message shown across the top of every
// page, for outages and announcements.

const maxNoticeLen = 280

type siteNotice struct {
	Message   string     `json:"message"`
	Tone      string     `json:"tone"` // info, warning, outage
	Active    bool       `json:"active"`
	UpdatedAt *time.Time `json:"updated_at"`
}

func noticeJSON(n db.SiteNotice) siteNotice {
	return siteNotice{Message: n.Message, Tone: n.Tone, Active: n.Active, UpdatedAt: timePtr(n.UpdatedAt)}
}

// clean trims the notice and returns what's wrong with it, or "".
func (n *siteNotice) clean() string {
	n.Message = strings.Join(strings.Fields(n.Message), " ")
	switch n.Tone {
	case "info", "warning", "outage":
	default:
		return "tone must be info, warning, or outage"
	}
	if utf8.RuneCountInString(n.Message) > maxNoticeLen {
		return "message is too long (280 characters at most)"
	}
	if n.Active && n.Message == "" {
		return "write a message before showing it"
	}
	return ""
}

func registerNoticeRoutes(mux *http.ServeMux, admin func(http.HandlerFunc) http.HandlerFunc, queries *db.Queries) {
	mux.HandleFunc("GET /notice", noticeHandler(queries, false))
	mux.HandleFunc("GET /admin/notice", admin(noticeHandler(queries, true)))
	mux.HandleFunc("PUT /admin/notice", admin(saveNoticeHandler(queries)))
}

// noticeHandler serves the notice. The public version leaves out a hidden
// message, which may be a draft.
func noticeHandler(queries *db.Queries, drafts bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		row, err := queries.GetSiteNotice(r.Context())
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			log.Println("site notice:", err)
			writeError(w, http.StatusInternalServerError, "error loading notice")
			return
		}
		notice := noticeJSON(row)
		if err != nil || (!drafts && !row.Active) {
			notice = siteNotice{Tone: "info"}
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, notice)
	}
}

func saveNoticeHandler(queries *db.Queries) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body siteNotice
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&body); err != nil {
			writeError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		if problem := body.clean(); problem != "" {
			writeError(w, http.StatusBadRequest, problem)
			return
		}
		row, err := queries.SaveSiteNotice(r.Context(), db.SaveSiteNoticeParams{
			Message: body.Message, Tone: body.Tone, Active: body.Active,
		})
		if err != nil {
			log.Println("saving site notice:", err)
			writeError(w, http.StatusInternalServerError, "error saving notice")
			return
		}
		log.Printf("admin %s updated the site notice (active=%t)", emailFromContext(r), row.Active)
		writeJSON(w, http.StatusOK, noticeJSON(row))
	}
}
