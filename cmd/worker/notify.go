package main

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	db "github.com/oscusm/PingMyNest/internal/db"
	"github.com/oscusm/PingMyNest/internal/notify"
)

// notifyWatchers emails everyone watching the section and returns how many
// were watching and how many emails went out.
func notifyWatchers(ctx context.Context, queries *db.Queries, sender *notify.EmailSender, classNbr int32, subject, catalogNbr, section, descr string, avail int, detectedAt time.Time) (watching, notified int) {
	watchers, err := queries.GetActiveWatchersForSection(
		ctx,
		pgtype.Int4{Int32: classNbr, Valid: true},
	)
	if err != nil {
		log.Println("error getting watchers:", err)
		return 0, 0
	}

	for _, watcher := range watchers {
		emailErr := sender.SendSeatOpenedEmail(watcher.Email, subject, catalogNbr, section, descr, avail, detectedAt)
		if emailErr != nil {
			log.Printf("error sending email to user %d: %v\n", watcher.ID, emailErr)
		}
		// also ping any device the student turned notifications on for
		pushed, err := pushSender.SendToUser(ctx, queries, watcher.ID, seatPush(subject, catalogNbr, section, avail, detectedAt))
		if err != nil {
			log.Printf("error pushing to user %d: %v\n", watcher.ID, err)
		}
		if emailErr != nil && pushed == 0 {
			continue // don't deactivate if nothing reached them, they should still get notified next time
		}
		log.Println("notified user", watcher.ID)
		notified++

		err = queries.DeactivateWatch(ctx, db.DeactivateWatchParams{
			UserID: pgtype.Int4{
				Int32: watcher.ID,
				Valid: true,
			},
			ClassNbr: pgtype.Int4{
				Int32: classNbr,
				Valid: true,
			},
		})
		if err != nil {
			log.Printf("error deactivating watch for user %d: %v\n", watcher.ID, err)
		}
	}
	return len(watchers), notified
}

// pushSender delivers browser notifications; set in main, a no-op without
// VAPID keys.
var pushSender *notify.PushSender

// seatPush is the phone version of the seat-open email, with the same
// "when we checked" time so a stale count doesn't read as live.
func seatPush(subject, catalogNbr, section string, avail int, detectedAt time.Time) notify.PushMessage {
	seats := fmt.Sprintf("%d seat", avail)
	if avail != 1 {
		seats += "s"
	}
	course := subject + " " + catalogNbr
	return notify.PushMessage{
		Title: fmt.Sprintf("Seat open: %s §%s", course, section),
		Body:  seats + " open when we checked SOAR at " + notify.FormatDetectedAt(detectedAt) + ". Register before it fills again.",
		URL:   "/go/soar",
		Tag:   "seat-" + subject + catalogNbr + section,
	}
}
