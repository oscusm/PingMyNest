package main

import (
	"log"
	"net/http"
	"sync"
	"time"

	db "github.com/oscusm/PingMyNest/internal/db"
)

// popularCourse is one course students have been watching.
type popularCourse struct {
	Subject    string `json:"subject"`
	CatalogNbr string `json:"catalog_nbr"`
}

// popularHandler serves the most-watched courses, for the home page's
// "Popular" chips. Only course codes go out, no counts, and the query
// skips any course with fewer than three watchers.
func popularHandler(queries *db.Queries) http.HandlerFunc {
	const ttl = 10 * time.Minute
	var (
		mu      sync.Mutex
		cached  []popularCourse
		expires time.Time
	)
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method not allowed")
			return
		}
		mu.Lock()
		defer mu.Unlock()
		if cached == nil || time.Now().After(expires) {
			rows, err := queries.PopularCourses(r.Context(), 5)
			if err != nil {
				log.Println("popular courses:", err)
				writeError(w, http.StatusInternalServerError, "error loading popular courses")
				return
			}
			list := make([]popularCourse, 0, len(rows))
			for _, row := range rows {
				list = append(list, popularCourse{Subject: row.Subject, CatalogNbr: row.CatalogNbr})
			}
			cached, expires = list, time.Now().Add(ttl)
		}
		w.Header().Set("Cache-Control", "public, max-age=600")
		writeJSON(w, http.StatusOK, map[string]any{"courses": cached})
	}
}
