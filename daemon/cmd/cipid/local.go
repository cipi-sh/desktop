package main

import (
	"net/http"

	"github.com/cipi-sh/desktop/daemon/internal/server"
	"github.com/cipi-sh/desktop/daemon/internal/store"
)

// localHandler serves the local environment (/v1/). Until it is set up, nil:
// the server answers 503.
func localHandler(_ *store.Store, _ *server.Hub) http.Handler {
	return nil
}
