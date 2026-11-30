ARG NGINX_VERSION=1.29.4
ARG CRS_VERSION=4.8.0

FROM nginxinc/nginx-unprivileged:${NGINX_VERSION}-alpine AS builder
ARG NGINX_VERSION
ARG CRS_VERSION

USER root
RUN apk add --no-cache \
      git ca-certificates curl tar python3 \
      build-base automake autoconf libtool \
      pcre-dev pcre2-dev libxml2-dev yajl-dev curl-dev openssl-dev zlib-dev linux-headers

WORKDIR /build

# 1. Pobranie, łata nagłówków <cstdint> pod nowy g++ i kompilacja libmodsecurity (bez examples)
RUN git clone --depth 1 --branch v3.0.13 https://github.com/owasp-modsecurity/ModSecurity.git \
  && cd ModSecurity \
  && git submodule update --init --depth 1 \
  && python3 -c 'import pathlib; [p.write_text("#include <cstdint>\n" + p.read_text(encoding="utf-8"), encoding="utf-8") for p in list(pathlib.Path("headers").rglob("*.h")) + list(pathlib.Path("src").rglob("*.h")) if p.is_file() and "#include <cstdint>" not in p.read_text(encoding="utf-8")]' \
  && ./build.sh \
  && ./configure \
  && sed -i 's/\bexamples\b//g' Makefile \
  && make -j2 \
  && make install

# 2. Konektor ModSecurity-nginx dopasowany do wersji Nginx
RUN cd /build \
  && git clone --depth 1 --branch v1.0.3 https://github.com/owasp-modsecurity/ModSecurity-nginx.git \
  && curl -fsSL "https://nginx.org/download/nginx-${NGINX_VERSION}.tar.gz" | tar -xz \
  && cd "nginx-${NGINX_VERSION}" \
  && export MODSECURITY_INC=/usr/local/modsecurity/include \
  && export MODSECURITY_LIB=/usr/local/modsecurity/lib \
  && ./configure --with-compat --add-dynamic-module=../ModSecurity-nginx \
  && make modules \
  && cp objs/ngx_http_modsecurity_module.so /tmp/

# 3. Reguły OWASP CRS
RUN curl -fsSL "https://github.com/coreruleset/coreruleset/archive/refs/tags/v${CRS_VERSION}.tar.gz" | tar -xz \
  && mkdir -p /opt/owasp-crs \
  && cp -r "coreruleset-${CRS_VERSION}/rules" /opt/owasp-crs/

# --- Obraz docelowy ---
FROM nginxinc/nginx-unprivileged:${NGINX_VERSION}-alpine

USER root
RUN apk update && apk upgrade --no-cache \
      libstdc++ pcre pcre2 libxml2 yajl curl \
  && mkdir -p /etc/modsecurity /var/log/modsecurity /etc/nginx/modules \
  && chown -R nginx:nginx /var/log/modsecurity /etc/modsecurity

COPY --from=builder /usr/local/modsecurity /usr/local/modsecurity
COPY --from=builder /tmp/ngx_http_modsecurity_module.so /etc/nginx/modules/
COPY --from=builder /opt/owasp-crs/rules /etc/modsecurity/rules

# Ładowanie modułu dynamicznego w kontekście głównym Nginx
RUN sed -i '1i load_module /etc/nginx/modules/ngx_http_modsecurity_module.so;' /etc/nginx/nginx.conf

COPY modsecurity.conf /etc/modsecurity/modsecurity.conf
COPY crs-setup.conf /etc/modsecurity/crs-setup.conf
COPY nginx.conf.template /etc/nginx/templates/default.conf.template

USER nginx
ENV BACKEND_URL=http://backend:5000
ENV FRONTEND_URL=http://frontend:8080
ENV CSP_CONNECT_SRC="'self'"
ENV HSTS_MAX_AGE=0

EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1