package usm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// USM's real endpoints. In dev, SearchURL points at the replica mock instead
// and WarmUpURL is empty (the mock has no session).
const (
	RealSearchURL = "https://soar.usm.edu/psc/guest/EMPLOYEE/SA/s/WEBLIB_HCX_CM.H_CLASS_SEARCH.FieldFormula.IScript_ClassSearch"
	RealWarmUpURL = "https://soar.usm.edu/psc/guest/EMPLOYEE/SA/s/WEBLIB_HCX_CM.H_CLASS_SEARCH.FieldFormula.IScript_Main"
	// sessions last a while; re-warm proactively well before they would expire
	sessionMaxAge = 20 * time.Minute
)

// errNeedSession means USM answered with a redirect or HTML instead of JSON:
// our guest session cookie is missing or expired.
var errNeedSession = errors.New("usm: session expired")

// Client talks to USM's public class search. It keeps the guest session
// cookie USM requires (without it, searches 302 to an HTML page), spaces
// requests at least Gap apart, and caches results for CacheTTL.
type Client struct {
	SearchURL string
	WarmUpURL string // "" = no session needed (replica mock)
	UserAgent string
	Gap       time.Duration // minimum time between requests to USM
	CacheTTL  time.Duration // 0 disables the cache

	http *http.Client

	mu          sync.Mutex // serializes requests so Gap holds across goroutines
	lastReq     time.Time
	lastWarm    time.Time
	lastLatency time.Duration // of the most recent request; guarded by mu

	cacheMu sync.Mutex
	cache   map[string]cached

	// counted since the last TakeCounts, for the activity stats
	requests  atomic.Int64
	cacheHits atomic.Int64
	// response time of requests to USM, for the status page
	latencyNs atomic.Int64
	latencyN  atomic.Int64
}

// TakeLatency returns the average response time of requests to USM since the
// previous call (n = 0 if there were none), and resets it.
func (c *Client) TakeLatency() (avg time.Duration, n int64) {
	total, n := c.latencyNs.Swap(0), c.latencyN.Swap(0)
	if n == 0 {
		return 0, 0
	}
	return time.Duration(total / n), n
}

// Probe checks that USM's class search answers, with one request to the
// session page, through the same politeness gap as searches. It refreshes
// the guest session as a side effect.
func (c *Client) Probe(ctx context.Context) (status int, latency time.Duration, err error) {
	target := c.WarmUpURL
	if target == "" {
		target = c.SearchURL
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	resp, err := c.get(ctx, target)
	latency = c.lastLatency
	if err != nil {
		return 0, latency, err
	}
	resp.Body.Close()
	if target == c.WarmUpURL {
		c.lastWarm = time.Now()
	}
	return resp.StatusCode, latency, nil
}

// TakeCounts returns how many requests went to USM and how many searches the
// cache answered since the previous call, and resets both.
func (c *Client) TakeCounts() (requests, cacheHits int64) {
	return c.requests.Swap(0), c.cacheHits.Swap(0)
}

type cached struct {
	res     *SearchResponse
	expires time.Time
}

func NewClient(searchURL, warmUpURL, userAgent string, gap, cacheTTL time.Duration) *Client {
	jar, _ := cookiejar.New(nil)
	return &Client{
		SearchURL: searchURL,
		WarmUpURL: warmUpURL,
		UserAgent: userAgent,
		Gap:       gap,
		CacheTTL:  cacheTTL,
		http: &http.Client{
			Timeout: 15 * time.Second,
			Jar:     jar,
			// a redirect means "no session"; handle it instead of following it to HTML
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		cache: map[string]cached{},
	}
}

// Search runs IScript_ClassSearch with q (subject, term, filters...).
// Responses are served from cache for CacheTTL.
func (c *Client) Search(ctx context.Context, q url.Values) (*SearchResponse, error) {
	key := q.Encode()
	if res, ok := c.fromCache(key); ok {
		c.cacheHits.Add(1)
		return res, nil
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	// another caller may have filled it while we waited for the lock
	if res, ok := c.fromCache(key); ok {
		c.cacheHits.Add(1)
		return res, nil
	}

	if c.WarmUpURL != "" && time.Since(c.lastWarm) > sessionMaxAge {
		if err := c.warmUp(ctx); err != nil {
			return nil, err
		}
	}
	res, err := c.search(ctx, key)
	if errors.Is(err, errNeedSession) && c.WarmUpURL != "" {
		if err := c.warmUp(ctx); err != nil {
			return nil, err
		}
		res, err = c.search(ctx, key)
	}
	if err != nil {
		return nil, err
	}
	c.toCache(key, res)
	return res, nil
}

func (c *Client) search(ctx context.Context, rawQuery string) (*SearchResponse, error) {
	resp, err := c.get(ctx, c.SearchURL+"?"+rawQuery)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 300 && resp.StatusCode < 400 {
		return nil, errNeedSession
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("usm: unexpected status %d", resp.StatusCode)
	}
	if !strings.Contains(resp.Header.Get("Content-Type"), "json") {
		return nil, errNeedSession
	}
	var res SearchResponse
	if err := json.NewDecoder(resp.Body).Decode(&res); err != nil {
		return nil, fmt.Errorf("usm: invalid JSON: %w", err)
	}
	return &res, nil
}

func (c *Client) warmUp(ctx context.Context) error {
	resp, err := c.get(ctx, c.WarmUpURL)
	if err != nil {
		return fmt.Errorf("usm: warming up session: %w", err)
	}
	resp.Body.Close()
	c.lastWarm = time.Now()
	return nil
}

// get waits out the politeness gap, then sends the request. Callers hold c.mu.
func (c *Client) get(ctx context.Context, rawURL string) (*http.Response, error) {
	if wait := c.Gap - time.Since(c.lastReq); wait > 0 {
		select {
		case <-time.After(wait):
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	c.lastReq = time.Now()
	c.requests.Add(1)

	req, err := http.NewRequestWithContext(ctx, "GET", rawURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", c.UserAgent)
	req.Header.Set("Accept", "application/json, text/plain, */*")
	sent := time.Now()
	resp, err := c.http.Do(req)
	c.lastLatency = time.Since(sent)
	if err == nil {
		c.latencyNs.Add(int64(c.lastLatency))
		c.latencyN.Add(1)
	}
	return resp, err
}

func (c *Client) fromCache(key string) (*SearchResponse, bool) {
	if c.CacheTTL <= 0 {
		return nil, false
	}
	c.cacheMu.Lock()
	defer c.cacheMu.Unlock()
	e, ok := c.cache[key]
	if !ok || time.Now().After(e.expires) {
		return nil, false
	}
	return e.res, true
}

func (c *Client) toCache(key string, res *SearchResponse) {
	if c.CacheTTL <= 0 {
		return
	}
	c.cacheMu.Lock()
	defer c.cacheMu.Unlock()
	if len(c.cache) > 2000 { // crude bound; entries only live a minute anyway
		now := time.Now()
		for k, e := range c.cache {
			if now.After(e.expires) {
				delete(c.cache, k)
			}
		}
	}
	c.cache[key] = cached{res: res, expires: time.Now().Add(c.CacheTTL)}
}
