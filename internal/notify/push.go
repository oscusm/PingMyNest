package notify

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"

	webpush "github.com/SherClockHolmes/webpush-go"

	db "github.com/oscusm/PingMyNest/internal/db"
)

// PushSender delivers Web Push notifications to the devices a student
// allowed. VAPID keys come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY
// (generate a pair with `go run ./cmd/api -gen-vapid`); without them push is
// off and every send is a no-op.
type PushSender struct {
	PublicKey  string
	privateKey string
	subject    string // "mailto:..." or an https URL, sent to push services
}

func NewPushSender(publicKey, privateKey, subject string) *PushSender {
	return &PushSender{PublicKey: strings.TrimSpace(publicKey), privateKey: strings.TrimSpace(privateKey), subject: strings.TrimSpace(subject)}
}

// Enabled reports whether VAPID keys are configured.
func (p *PushSender) Enabled() bool { return p != nil && p.PublicKey != "" && p.privateKey != "" }

// PushMessage is what the service worker (frontend/public/sw.js) shows.
type PushMessage struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	// URL opens when the notification is tapped; a path on our site.
	URL string `json:"url"`
	// Tag replaces an earlier notification with the same tag on the device.
	Tag string `json:"tag,omitempty"`
}

// pushStore is the slice of db.Queries the sender needs.
type pushStore interface {
	ListPushSubscriptions(ctx context.Context, userID int32) ([]db.PushSubscription, error)
	DeletePushSubscriptionByEndpoint(ctx context.Context, endpoint string) error
	TouchPushSubscription(ctx context.Context, id int32) error
}

// SendToUser pushes msg to every device of the user and returns how many
// took it. Devices the push service says are gone get forgotten.
func (p *PushSender) SendToUser(ctx context.Context, store pushStore, userID int32, msg PushMessage) (int, error) {
	if !p.Enabled() {
		return 0, nil
	}
	subs, err := store.ListPushSubscriptions(ctx, userID)
	if err != nil {
		return 0, err
	}
	payload, err := json.Marshal(msg)
	if err != nil {
		return 0, err
	}
	delivered := 0
	var lastErr error
	for _, s := range subs {
		if err := p.send(ctx, payload, s.Endpoint, s.P256dh, s.Auth, msg.Tag); err != nil {
			if err == errGone {
				if derr := store.DeletePushSubscriptionByEndpoint(ctx, s.Endpoint); derr != nil {
					log.Println("push: forgetting expired device:", derr)
				}
				continue
			}
			lastErr = err
			continue
		}
		delivered++
		if err := store.TouchPushSubscription(ctx, s.ID); err != nil {
			log.Println("push: touch:", err)
		}
	}
	if delivered == 0 && lastErr != nil {
		return 0, lastErr
	}
	return delivered, nil
}

var errGone = fmt.Errorf("push subscription expired")

func (p *PushSender) send(ctx context.Context, payload []byte, endpoint, p256dh, auth, topic string) error {
	resp, err := webpush.SendNotificationWithContext(ctx, payload, &webpush.Subscription{
		Endpoint: endpoint,
		Keys:     webpush.Keys{P256dh: p256dh, Auth: auth},
	}, &webpush.Options{
		HTTPClient:      httpClient,
		Subscriber:      p.subject,
		VAPIDPublicKey:  p.PublicKey,
		VAPIDPrivateKey: p.privateKey,
		TTL:             6 * 60 * 60, // a morning note is stale by the afternoon
		Topic:           topicHeader(topic),
		Urgency:         webpush.UrgencyNormal,
	})
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone:
		return errGone
	case resp.StatusCode >= 300:
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("push service returned %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

// topicHeader keeps a tag usable as the Topic header (URL-safe base64
// alphabet, at most 32 characters).
func topicHeader(tag string) string {
	var b strings.Builder
	for _, r := range tag {
		if b.Len() == 32 {
			break
		}
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '_' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// GenerateVAPIDKeys makes a new key pair for VAPID_PRIVATE_KEY / VAPID_PUBLIC_KEY.
func GenerateVAPIDKeys() (private, public string, err error) { return webpush.GenerateVAPIDKeys() }
