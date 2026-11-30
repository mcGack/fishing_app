# Varnish Cache (oficjalny obraz) jako jedyny publiczny punkt wejścia.
# VCL poniżej dopina dwa przykłady z dokumentacji Varnish:
#   - WebSocket: return (pipe) zanim wbudowany vcl_pipe ustawi Connection: close
#   - statyczne pliki: ciasteczko nie może wyłączać współdzielonego cache /assets/
# Resztę zostawia wbudowanemu VCL (Cache-Control z nginx: 1 rok dla /assets/, no-cache dla HTML,
# no-store dla API).
vcl 4.1;

backend default {
    .host = "frontend";
    .port = "8080";
    .connect_timeout = 3s;
    # Long-poll Socket.IO trzyma żądanie kilkadziesiąt sekund; pipe czatu bywa bezczynny godzinę.
    .first_byte_timeout = 120s;
    .between_bytes_timeout = 3600s;
}

sub vcl_recv {
    # Varnish jest brzegiem: adres klienta bierzemy z połączenia, nie z nagłówka od przeglądarki.
    if (req.restarts == 0) {
        set req.http.X-Forwarded-For = client.ip;
    }

    if (req.http.Upgrade ~ "(?i)websocket") {
        return (pipe);
    }

    if (req.url ~ "^/(api/|socket\.io|healthz)") {
        return (pass);
    }

    if (req.url ~ "^/assets/") {
        unset req.http.Cookie;
    }
}

sub vcl_pipe {
    if (req.http.upgrade) {
        set bereq.http.upgrade = req.http.upgrade;
        set bereq.http.connection = req.http.connection;
    }
    return (pipe);
}

sub vcl_deliver {
    if (obj.hits > 0) {
        set resp.http.X-Cache = "HIT";
    } else {
        set resp.http.X-Cache = "MISS";
    }
    # Via i X-Varnish zdradzają wersję cache. Nagłówki bezpieczeństwa z nginx zostają.
    unset resp.http.Via;
    unset resp.http.X-Varnish;
}
