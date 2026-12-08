// Package server is how cipid is reached: an HTTP server on a Unix socket
// (0600, in a 0700 folder) for Cipi Desktop's window and cipi-cli, and — in
// preview mode only — on 127.0.0.1 with the interface's files, to open it in
// a browser.
//
//	POST /ipc/{channel}   a channel of the interface (servers:list, api:call…)
//	GET  /events          server-sent events: {"event": "...", "payload": ...}
//	     /v1/...          the local environment (github.com/cipi-sh/cli/pkg/local)
package server

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/cipi-sh/desktop/daemon/internal/service"
)

// Hub fans events out to every open /events stream.
type Hub struct {
	mu      sync.Mutex
	clients map[chan []byte]struct{}
}

// NewHub returns an empty hub.
func NewHub() *Hub { return &Hub{clients: map[chan []byte]struct{}{}} }

// Emit sends an event to every listener; a slow one misses it.
func (h *Hub) Emit(event string, payload any) {
	data, err := json.Marshal(map[string]any{"event": event, "payload": payload})
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		select {
		case c <- data:
		default:
		}
	}
}

func (h *Hub) serve(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", 500)
		return
	}
	c := make(chan []byte, 64)
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.mu.Unlock()
	defer func() {
		h.mu.Lock()
		delete(h.clients, c)
		h.mu.Unlock()
	}()
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	fmt.Fprint(w, ": connected\n\n")
	flusher.Flush()
	for {
		select {
		case <-r.Context().Done():
			return
		case data := <-c:
			fmt.Fprintf(w, "data: %s\n\n", data)
			flusher.Flush()
		}
	}
}

// Options of the server.
type Options struct {
	Handlers map[string]service.Handler
	Hub      *Hub
	// Local serves /v1/ (the local environment); nil answers 503.
	Local http.Handler
	// Renderer, in preview mode: the folder of the interface's files.
	Renderer string
}

// Handler builds the routes.
func Handler(o Options) http.Handler {
	mux := http.NewServeMux()
	ipc := func(prefix string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodPost {
				http.Error(w, "POST only", http.StatusMethodNotAllowed)
				return
			}
			channel := strings.TrimPrefix(r.URL.Path, prefix)
			handler := o.Handlers[channel]
			if handler == nil {
				http.Error(w, "Unknown channel "+channel, http.StatusNotFound)
				return
			}
			body, _ := io.ReadAll(io.LimitReader(r.Body, 32<<20))
			result, err := handler(service.Decode(body))
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			if result == nil {
				fmt.Fprint(w, "null")
				return
			}
			_ = json.NewEncoder(w).Encode(result)
		}
	}
	mux.HandleFunc("/ipc/", ipc("/ipc/"))
	mux.HandleFunc("/events", o.Hub.serve)
	if o.Local != nil {
		mux.Handle("/v1/", o.Local)
	} else {
		mux.HandleFunc("/v1/", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusServiceUnavailable)
			fmt.Fprint(w, `{"message":"the local environment is not available"}`)
		})
	}
	if o.Renderer != "" {
		// The browser preview of the interface, as dev/preview-server did.
		mux.HandleFunc("/__ipc/", ipc("/__ipc/"))
		mux.HandleFunc("/__events", o.Hub.serve)
		files := http.FileServer(http.Dir(o.Renderer))
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			files.ServeHTTP(w, r)
		})
	}
	return mux
}

// ListenSocket listens on a Unix socket only the user can reach.
func ListenSocket(path string) (net.Listener, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	_ = os.Chmod(filepath.Dir(path), 0o700)
	if conn, err := net.Dial("unix", path); err == nil {
		conn.Close()
		return nil, fmt.Errorf("cipid is already running on %s", path)
	}
	_ = os.Remove(path)
	ln, err := net.Listen("unix", path)
	if err != nil {
		return nil, err
	}
	if err := os.Chmod(path, 0o600); err != nil {
		ln.Close()
		return nil, err
	}
	return ln, nil
}

// Serve runs the server until the listener closes.
func Serve(ln net.Listener, h http.Handler) error {
	srv := &http.Server{Handler: h, ErrorLog: log.New(io.Discard, "", 0)}
	return srv.Serve(ln)
}
