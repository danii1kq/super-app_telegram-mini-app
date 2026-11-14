package doc

import (
	"net/http"
	"net/http/httputil"
	"net/url"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

// RegisterWeb serves the complete Docgen UI and its API on the SruNal origin.
func (c *Client) RegisterWeb(mux *http.ServeMux) {
	target, err := url.Parse(c.baseURL)
	if err != nil || target.Host == "" || (target.Scheme != "http" && target.Scheme != "https") {
		return
	}
	proxy := httputil.NewSingleHostReverseProxy(target)
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.ResponseHeaderTimeout = 30 * time.Second
	proxy.Transport = transport
	proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		httpapi.WriteError(w, httpapi.Conflict("doc_unavailable", "Docgen временно недоступен"))
	}
	mux.Handle("/docgen/", http.StripPrefix("/docgen", proxy))
}
