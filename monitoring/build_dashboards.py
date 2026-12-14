#!/usr/bin/env python3
"""Generate the Grigou Grafana dashboards (JSON) in monitoring/dashboards/.

Usage: python3 monitoring/build_dashboards.py
Then copy monitoring/dashboards/*.json to the server in
/opt/monitoring/grafana/provisioning/dashboards/grigou/ (Grafana reloads them
on its own every 30 s).
"""
import json
from pathlib import Path

OUT = Path(__file__).parent / "dashboards"

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
_id = 0


def nid():
    global _id
    _id += 1
    return _id


def grid(x, y, w, h):
    return {"x": x, "y": y, "w": w, "h": h}


def row(title, y):
    return {"type": "row", "title": title, "id": nid(), "gridPos": grid(0, y, 24, 1), "collapsed": False, "panels": []}


def ds_var(name, label, typ):
    return {"name": name, "label": label, "type": "datasource", "query": typ, "hide": 0,
            "current": {}, "refresh": 1, "options": []}


# ---------------------------------------------------------------------------
# Dashboard 1: Site traffic (Loki, JSON nginx logs)
# ---------------------------------------------------------------------------
LOKI = {"type": "loki", "uid": "${loki}"}
SEL = '{container="grigou_nginx", stream="stdout"} |= "\\"host\\":"'
HOST = '| host=~"(www\\\\.)?grigou\\\\.fr"'
STATIC = '| uri !~ "/_next/.*|/favicon.*|/api/.*|.*\\\\.(js|css|map|png|jpe?g|gif|svg|ico|webp|woff2?|txt|xml)$"'
BOTS = '(?i).*(bot|crawl|spider|slurp|curl|wget|python|go-http|httpclient|scan|zgrab|masscan|nmap|headless|java/|okhttp|libwww).*'


def q(fields):
    """Logs selector + extraction of the given JSON fields only."""
    return f'{SEL} | json {", ".join(fields)} {HOST}'


def loki_target(expr, legend="", instant=False, ref="A"):
    return {"refId": ref, "datasource": LOKI, "expr": expr, "legendFormat": legend,
            "queryType": "instant" if instant else "range"}


def stat(title, targets, pos, unit="short", decimals=0, thresholds=None, color_mode="value", desc=""):
    steps = thresholds or [{"color": "blue", "value": None}]
    return {"type": "stat", "title": title, "id": nid(), "gridPos": pos, "description": desc,
            "datasource": targets[0]["datasource"], "targets": targets,
            "fieldConfig": {"defaults": {"unit": unit, "decimals": decimals,
                                         "thresholds": {"mode": "absolute", "steps": steps},
                                         "color": {"mode": "thresholds"}}, "overrides": []},
            "options": {"reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False},
                        "colorMode": color_mode, "graphMode": "none", "textMode": "value",
                        "justifyMode": "center", "orientation": "auto"}}


def timeseries(title, targets, pos, unit="short", stack=False, interval=None, overrides=None, desc="",
               draw="line", fill=10):
    p = {"type": "timeseries", "title": title, "id": nid(), "gridPos": pos, "description": desc,
         "datasource": targets[0]["datasource"], "targets": targets,
         "fieldConfig": {"defaults": {"unit": unit, "custom": {
             "drawStyle": draw, "lineWidth": 2, "fillOpacity": fill, "showPoints": "never",
             "stacking": {"mode": "normal" if stack else "none", "group": "A"}},
             "color": {"mode": "palette-classic"}}, "overrides": overrides or []},
         "options": {"legend": {"displayMode": "list", "placement": "bottom", "showLegend": True},
                     "tooltip": {"mode": "multi", "sort": "desc"}}}
    if interval:
        p["interval"] = interval
    return p


def bars(title, target, label, pos, unit="short", desc=""):
    return {"type": "bargauge", "title": title, "id": nid(), "gridPos": pos, "description": desc,
            "datasource": target["datasource"], "targets": [target],
            "fieldConfig": {"defaults": {"unit": unit, "displayName": "${__field.labels." + label + "}",
                                         "color": {"mode": "continuous-BlYlRd"},
                                         "thresholds": {"mode": "absolute", "steps": [{"color": "green", "value": None}]}},
                            "overrides": []},
            "options": {"orientation": "horizontal", "displayMode": "basic", "showUnfilled": True,
                        "valueMode": "text", "namePlacement": "left", "sizing": "auto",
                        "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}}}


def color_override(name, color):
    return {"matcher": {"id": "byName", "options": name},
            "properties": [{"id": "color", "value": {"mode": "fixed", "fixedColor": color}}]}


def traffic_dashboard():
    R = "[$__range]"
    I = "[$__interval]"
    panels = []
    y = 0
    panels.append(row("Vue d'ensemble (période sélectionnée)", y)); y += 1
    panels += [
        stat("Requêtes", [loki_target(f'sum(count_over_time({q(["host"])} {R}))', instant=True)], grid(0, y, 4, 4),
             desc="Toutes les requêtes HTTP vers grigou.fr (pages, API, fichiers statiques)."),
        stat("Pages vues", [loki_target(f'sum(count_over_time({q(["host", "uri", "status"])} {STATIC} | status < 400 {R}))', instant=True)],
             grid(4, y, 4, 4), desc="Requêtes vers des pages (hors API, fichiers statiques et erreurs)."),
        stat("Visiteurs uniques (IP)", [loki_target(f'count(sum by (remote_addr) (count_over_time({q(["host", "remote_addr", "user_agent"])} | user_agent !~ "{BOTS}" {R})))', instant=True)],
             grid(8, y, 4, 4), desc="Adresses IP distinctes, robots exclus."),
        stat("Erreurs 5xx", [loki_target(f'sum(count_over_time({q(["host", "status"])} | status >= 500 {R})) or vector(0)', instant=True)],
             grid(12, y, 4, 4), thresholds=[{"color": "green", "value": None}, {"color": "orange", "value": 1}, {"color": "red", "value": 20}],
             desc="Erreurs serveur (app ou nginx). Doit rester à 0."),
        stat("Temps de réponse p95", [loki_target(f'quantile_over_time(0.95, {q(["host", "request_time"])} | unwrap request_time {R}) by ()', instant=True)],
             grid(16, y, 4, 4), unit="s", decimals=2,
             thresholds=[{"color": "green", "value": None}, {"color": "orange", "value": 0.5}, {"color": "red", "value": 1.5}],
             desc="95 % des requêtes sont servies plus vite que ça."),
        stat("Part des robots", [loki_target(
            f'100 * sum(count_over_time({q(["host", "user_agent"])} | user_agent =~ "{BOTS}" {R})) / sum(count_over_time({q(["host"])} {R}))', instant=True)],
             grid(20, y, 4, 4), unit="percent", decimals=1, desc="Requêtes venant de robots, crawlers et scanners."),
    ]
    y += 4

    panels.append(row("Activité dans le temps", y)); y += 1
    panels += [
        timeseries("Requêtes par statut HTTP", [loki_target(
            f'sum by (code) (count_over_time({q(["host", "status"])} | label_format code="{{{{ substr 0 1 .status }}}}xx" {I}))', "{{code}}")],
            grid(0, y, 12, 8), stack=True, draw="bars", fill=80,
            overrides=[color_override("2xx", "green"), color_override("3xx", "blue"),
                       color_override("4xx", "orange"), color_override("5xx", "red")]),
        timeseries("Visiteurs uniques et pages vues", [
            loki_target(f'count(sum by (remote_addr) (count_over_time({q(["host", "remote_addr", "user_agent"])} | user_agent !~ "{BOTS}" {I})))', "Visiteurs uniques"),
            loki_target(f'sum(count_over_time({q(["host", "uri", "status"])} {STATIC} | status < 400 {I}))', "Pages vues", ref="B")],
            grid(12, y, 12, 8), interval="1h", desc="Agrégé par heure (ou plus pour les longues périodes)."),
    ]
    y += 8
    panels += [
        timeseries("Temps de réponse", [
            loki_target(f'quantile_over_time(0.50, {q(["host", "request_time"])} | unwrap request_time {I}) by ()', "p50"),
            loki_target(f'quantile_over_time(0.95, {q(["host", "request_time"])} | unwrap request_time {I}) by ()', "p95", ref="B"),
            loki_target(f'quantile_over_time(0.99, {q(["host", "request_time"])} | unwrap request_time {I}) by ()', "p99", ref="C")],
            grid(0, y, 12, 8), unit="s", interval="5m"),
        timeseries("Humains vs robots", [
            loki_target(f'sum(count_over_time({q(["host", "user_agent"])} | user_agent !~ "{BOTS}" {I}))', "Humains"),
            loki_target(f'sum(count_over_time({q(["host", "user_agent"])} | user_agent =~ "{BOTS}" {I}))', "Robots / scanners", ref="B")],
            grid(12, y, 12, 8), stack=True, interval="5m",
            overrides=[color_override("Humains", "green"), color_override("Robots / scanners", "purple")]),
    ]
    y += 8

    panels.append(row("Top (période sélectionnée)", y)); y += 1
    panels += [
        bars("Pages les plus visitées", loki_target(
            f'topk(15, sum by (uri) (count_over_time({q(["host", "uri", "status", "user_agent"])} {STATIC} | status < 400 | user_agent !~ "{BOTS}" {R})))', instant=True),
            "uri", grid(0, y, 8, 10)),
        bars("API les plus appelées", loki_target(
            f'topk(15, sum by (uri) (count_over_time({q(["host", "uri"])} | uri =~ "/api/.*" {R})))', instant=True),
            "uri", grid(8, y, 8, 10)),
        bars("Sources de trafic (sites référents)", loki_target(
            f'topk(15, sum by (referer) (count_over_time({q(["host", "referer"])} | referer != "" | referer !~ ".*grigou\\\\.fr.*" {R})))', instant=True),
            "referer", grid(16, y, 8, 10)),
    ]
    y += 10
    panels += [
        bars("Erreurs 4xx (pages introuvables, scanners)", loki_target(
            f'topk(15, sum by (uri) (count_over_time({q(["host", "uri", "status"])} | status >= 400 | status < 500 {R})))', instant=True),
            "uri", grid(0, y, 8, 10), desc="Beaucoup de /wp-admin, /.env, … = scans automatiques, sans danger."),
        bars("IP les plus actives", loki_target(
            f'topk(15, sum by (remote_addr) (count_over_time({q(["host", "remote_addr"])} {R})))', instant=True),
            "remote_addr", grid(8, y, 8, 10)),
        bars("Pages les plus lentes (p95)", loki_target(
            f'topk(15, quantile_over_time(0.95, {q(["host", "uri", "request_time"])} | uri !~ "/_next/.*" | unwrap request_time {R}) by (uri))', instant=True),
            "uri", grid(16, y, 8, 10), unit="s"),
    ]
    y += 10

    panels.append(row("Journaux", y)); y += 1
    panels += [
        {"type": "logs", "title": "Requêtes en erreur 5xx", "id": nid(), "gridPos": grid(0, y, 12, 10),
         "datasource": LOKI, "targets": [loki_target(f'{q(["host", "status"])} | status >= 500')],
         "options": {"showTime": True, "wrapLogMessage": True, "sortOrder": "Descending", "enableLogDetails": True}},
        {"type": "logs", "title": "Erreurs de l'application (grigou_app)", "id": nid(), "gridPos": grid(12, y, 12, 10),
         "datasource": LOKI, "targets": [loki_target('{container="grigou_app"} |~ "(?i)(error|exception|unhandled|fatal)"')],
         "options": {"showTime": True, "wrapLogMessage": True, "sortOrder": "Descending", "enableLogDetails": True}},
    ]

    return {
        "uid": "grigou-traffic", "title": "Grigou – Trafic du site", "tags": ["grigou", "nginx", "loki"],
        "timezone": "browser", "schemaVersion": 39, "editable": True, "refresh": "1m",
        "time": {"from": "now-24h", "to": "now"},
        "templating": {"list": [ds_var("loki", "Loki", "loki")]},
        "annotations": {"list": []}, "panels": panels,
        "description": "Trafic nginx de grigou.fr (logs JSON collectés par Promtail dans Loki).",
    }


# ---------------------------------------------------------------------------
# Dashboard 2: App activity (PostgreSQL, grafana_ro user)
# ---------------------------------------------------------------------------
PG = {"type": "grafana-postgresql-datasource", "uid": "grigou-pg"}


def sql(raw, fmt="table", ref="A"):
    return {"refId": ref, "datasource": PG, "rawQuery": True, "editorMode": "code", "format": fmt, "rawSql": raw}


def activity_dashboard():
    panels = []
    y = 0
    panels.append(row("Utilisateurs", y)); y += 1
    panels += [
        stat("Utilisateurs inscrits", [sql("SELECT count(*) FROM users")], grid(0, y, 4, 4)),
        stat("Nouveaux inscrits (période)", [sql("SELECT count(*) FROM users WHERE $__timeFilter(created_at)")], grid(4, y, 4, 4),
             thresholds=[{"color": "green", "value": None}]),
        stat("Actifs sur 24 h", [sql("SELECT count(*) FROM users WHERE last_login_at > now() - interval '24 hours'")], grid(8, y, 4, 4)),
        stat("Actifs sur 7 jours", [sql("SELECT count(*) FROM users WHERE last_login_at > now() - interval '7 days'")], grid(12, y, 4, 4)),
        stat("Actifs sur 30 jours", [sql("SELECT count(*) FROM users WHERE last_login_at > now() - interval '30 days'")], grid(16, y, 4, 4)),
        stat("E-mails vérifiés", [sql("SELECT round(100.0 * count(*) FILTER (WHERE email_verified) / nullif(count(*),0), 1) FROM users")],
             grid(20, y, 4, 4), unit="percent", decimals=1),
    ]
    y += 4
    panels += [
        timeseries("Inscriptions par jour", [sql(
            "SELECT $__timeGroupAlias(created_at, '1d', 0), count(*) AS \"Inscriptions\" FROM users "
            "WHERE $__timeFilter(created_at) GROUP BY 1 ORDER BY 1", fmt="time_series")],
            grid(0, y, 12, 8), draw="bars", fill=80),
        timeseries("Connexions par jour", [
            sql("SELECT $__timeGroupAlias(created_at, '1d', 0), count(*) AS \"Connexions\" FROM audit_logs "
                "WHERE action = 'LOGIN_SUCCESS' AND $__timeFilter(created_at) GROUP BY 1 ORDER BY 1", fmt="time_series"),
            sql("SELECT $__timeGroupAlias(created_at, '1d', 0), count(DISTINCT user_id) AS \"Utilisateurs distincts\" FROM audit_logs "
                "WHERE action = 'LOGIN_SUCCESS' AND $__timeFilter(created_at) GROUP BY 1 ORDER BY 1", fmt="time_series", ref="B")],
            grid(12, y, 12, 8), draw="bars", fill=60),
    ]
    y += 8

    panels.append(row("Utilisation", y)); y += 1
    panels += [
        stat("Transactions créées (période)", [sql("SELECT count(*) FROM transactions WHERE $__timeFilter(created_at)")], grid(0, y, 4, 4)),
        stat("Transactions au total", [sql("SELECT count(*) FROM transactions")], grid(4, y, 4, 4)),
        stat("Transactions récurrentes", [sql("SELECT count(*) FROM transactions WHERE is_recurring")], grid(8, y, 4, 4)),
        stat("Portefeuilles actifs", [sql("SELECT count(*) FROM wallets WHERE NOT coalesce(archived, false)")], grid(12, y, 4, 4)),
        stat("Partages de portefeuille acceptés", [sql("SELECT count(*) FROM wallet_shares WHERE accepted_at IS NOT NULL")], grid(16, y, 4, 4)),
        stat("Utilisateurs avec ≥1 transaction", [sql(
            "SELECT count(DISTINCT w.user_id) FROM transactions t JOIN wallets w ON w.id = t.wallet_id")], grid(20, y, 4, 4)),
    ]
    y += 4
    panels += [
        timeseries("Transactions créées par jour", [
            sql("SELECT $__timeGroupAlias(created_at, '1d', 0), "
                "count(*) FILTER (WHERE type = 'income') AS \"Revenus\", "
                "count(*) FILTER (WHERE type = 'outcome') AS \"Dépenses\" "
                "FROM transactions WHERE $__timeFilter(created_at) GROUP BY 1 ORDER BY 1", fmt="time_series")],
            grid(0, y, 12, 8), stack=True, draw="bars", fill=80,
            overrides=[color_override("Revenus", "green"), color_override("Dépenses", "orange")]),
        timeseries("Événements de sécurité par jour", [
            sql("SELECT $__timeGroupAlias(created_at, '1d', 0), action AS metric, count(*) AS value FROM audit_logs "
                "WHERE action <> 'LOGIN_SUCCESS' AND $__timeFilter(created_at) GROUP BY 1, 2 ORDER BY 1", fmt="time_series")],
            grid(12, y, 12, 8), stack=True, draw="bars", fill=80,
            desc="Inscriptions, demandes de réinitialisation de mot de passe, limitations de débit, …"),
    ]

    return {
        "uid": "grigou-activity", "title": "Grigou – Activité de l'application", "tags": ["grigou", "postgres"],
        "timezone": "browser", "schemaVersion": 39, "editable": True, "refresh": "5m",
        "time": {"from": "now-30d", "to": "now"},
        "templating": {"list": []}, "annotations": {"list": []}, "panels": panels,
        "description": "Indicateurs d'usage lus dans la base de prod via l'utilisateur en lecture seule grafana_ro "
                       "(comptages et dates uniquement : ni e-mails, ni montants, ni descriptions).",
    }


# ---------------------------------------------------------------------------
# Dashboard 3: Docker containers (cAdvisor metrics + Loki logs)
# ---------------------------------------------------------------------------
PROM = {"type": "prometheus", "uid": "${prometheus}"}
CSEL = 'name=~"$container"'


def prom_target(expr, legend="", instant=False, ref="A", fmt="time_series"):
    return {"refId": ref, "datasource": PROM, "expr": expr, "legendFormat": legend,
            "instant": instant, "range": not instant, "format": fmt}


def containers_dashboard():
    R = "[$__range]"
    panels = []
    y = 0
    panels.append(row("Ressources", y)); y += 1
    panels += [
        timeseries("CPU", [prom_target(f'sum by (name) (rate(container_cpu_usage_seconds_total{{{CSEL}}}[$__rate_interval]))',
                                       "{{name}}")], grid(0, y, 12, 8), unit="percentunit",
                   desc="1 = un cœur entier."),
        timeseries("Mémoire (RSS)", [prom_target(f'sum by (name) (container_memory_rss{{{CSEL}}})', "{{name}}")],
                   grid(12, y, 12, 8), unit="bytes"),
    ]
    y += 8
    panels += [
        timeseries("Réseau reçu", [prom_target(
            f'sum by (name) (rate(container_network_receive_bytes_total{{{CSEL}}}[$__rate_interval]))', "{{name}}")],
            grid(0, y, 12, 8), unit="Bps"),
        timeseries("Réseau envoyé", [prom_target(
            f'sum by (name) (rate(container_network_transmit_bytes_total{{{CSEL}}}[$__rate_interval]))', "{{name}}")],
            grid(12, y, 12, 8), unit="Bps"),
    ]
    y += 8
    panels.append(row("Disponibilité", y)); y += 1
    panels += [
        bars("Démarré depuis", prom_target(f'max by (name) (time() - container_start_time_seconds{{{CSEL}}})',
                                           instant=True), "name", grid(0, y, 12, 8), unit="s",
             desc="Temps écoulé depuis le dernier démarrage du conteneur."),
        bars("Démarrages sur la période", prom_target(
            f'count by (name) (count by (name, id) (last_over_time(container_start_time_seconds{{{CSEL}}}{R})))'
            f' + sum by (name) (changes(container_start_time_seconds{{{CSEL}}}{R})) - 1',
            instant=True), "name", grid(12, y, 12, 8),
             desc="Redémarrages ou recréations (redéploiement) du conteneur pendant la période affichée. 0 = stable."),
    ]
    y += 8
    panels.append(row("Journaux", y)); y += 1
    panels += [
        timeseries("Lignes de log par conteneur", [loki_target(
            'sum by (container) (count_over_time({container=~"$container"} [$__interval]))', "{{container}}")],
            grid(0, y, 12, 8), stack=True, draw="bars", fill=80),
        timeseries("Lignes d'erreur par conteneur", [loki_target(
            'sum by (container) (count_over_time({container=~"$container"} |~ "(?i)(error|exception|fatal|panic)" [$__interval]))',
            "{{container}}")], grid(12, y, 12, 8), stack=True, draw="bars", fill=80),
    ]
    y += 8
    panels.append(
        {"type": "logs", "title": "Journaux", "id": nid(), "gridPos": grid(0, y, 24, 14), "datasource": LOKI,
         "targets": [loki_target('{container=~"$container"} |~ "(?i)$search"')],
         "options": {"showTime": True, "wrapLogMessage": True, "sortOrder": "Descending", "enableLogDetails": True,
                     "showLabels": True}})

    container_var = {
        "name": "container", "label": "Conteneur", "type": "query", "datasource": PROM,
        "query": {"query": 'label_values(container_last_seen{name=~".+"}, name)', "refId": "containers"},
        "definition": 'label_values(container_last_seen{name=~".+"}, name)',
        "refresh": 2, "sort": 1, "multi": True, "includeAll": True, "allValue": ".+",
        "current": {"text": ["aw_app", "aw_db"], "value": ["aw_app", "aw_db"]}, "hide": 0, "options": []}
    search_var = {"name": "search", "label": "Filtre logs (regex)", "type": "textbox", "query": "", "hide": 0,
                  "current": {"text": "", "value": ""}}
    return {
        "uid": "docker-containers", "title": "Conteneurs Docker", "tags": ["docker", "cadvisor", "loki"],
        "timezone": "browser", "schemaVersion": 39, "editable": True, "refresh": "1m",
        "time": {"from": "now-24h", "to": "now"},
        "templating": {"list": [ds_var("prometheus", "Prometheus", "prometheus"), ds_var("loki", "Loki", "loki"),
                                container_var, search_var]},
        "annotations": {"list": []}, "panels": panels,
        "description": "CPU, mémoire, réseau, démarrages (cAdvisor) et journaux (Loki) de tous les conteneurs du VPS, "
                       "dont auctionwatcher (aw_app, aw_db).",
    }


# ---------------------------------------------------------------------------
# Dashboard 4: AuctionWatcher (aw_app / aw_db logs, nginx JSON logs, cAdvisor)
# ---------------------------------------------------------------------------
AW = '{container="aw_app"}'
AWDB = '{container="aw_db"}'
AW_NGX = '{container="grigou_nginx", stream="stdout"} |= "auctionwatcher.grigou.fr" | json host, status, method, uri, request_time, remote_addr | host = "auctionwatcher.grigou.fr"'
AW_ERR = '|~ "(?i)(erreur|error|interrompu|impossible|fatal|\\\\[ERR\\\\])"'
AW_CALC = '|= "Données complètes maison" | regexp "maison (?P<house>[0-9]+) calculées en (?P<dur>[0-9.]+) s"'
AW_CLIENTS = '|= "[WS]" |= " total)" | regexp "\\\\((?P<clients>[0-9]+) total\\\\)"'
AW_HOUSES = [color_override("maison 110", "blue"), color_override("maison 113", "red")]


def logs_panel(title, expr, pos):
    return {"type": "logs", "title": title, "id": nid(), "gridPos": pos, "datasource": LOKI,
            "targets": [loki_target(expr)],
            "options": {"showTime": True, "wrapLogMessage": True, "sortOrder": "Descending", "enableLogDetails": True}}


def auctionwatcher_dashboard():
    R = "[$__range]"
    I = "[$__interval]"
    N = '{name=~"aw_app|aw_db"}'
    panels = []
    y = 0

    panels.append(row("Santé", y)); y += 1
    up = [{"color": "red", "value": None}, {"color": "green", "value": 1}]
    panels += [
        stat("aw_app en ligne", [prom_target('count(container_last_seen{name="aw_app"} > time() - 60) or vector(0)',
                                             instant=True)], grid(0, y, 3, 4), thresholds=up,
             color_mode="background", desc="1 = le conteneur tourne (vu par cAdvisor dans la dernière minute)."),
        stat("aw_db en ligne", [prom_target('count(container_last_seen{name="aw_db"} > time() - 60) or vector(0)',
                                            instant=True)], grid(3, y, 3, 4), thresholds=up, color_mode="background"),
        stat("Démarré depuis", [prom_target('max(time() - container_start_time_seconds{name="aw_app"})', instant=True)],
             grid(6, y, 4, 4), unit="s", desc="Temps depuis le dernier (re)démarrage de aw_app."),
        stat("Clients WebSocket", [loki_target(f'max(max_over_time({AW} {AW_CLIENTS} | unwrap clients [6h]))',
                                               instant=True)], grid(10, y, 3, 4),
             desc="Dernier nombre de clients connectés annoncé par l'app (sur 6 h)."),
        stat("Mises à jour reçues", [loki_target(
            f'sum(count_over_time({AW} |= "Nouvelles données du collecteur" {R}))', instant=True)], grid(13, y, 4, 4),
             desc="Imports du collecteur (PC) signalés par NOTIFY aw_update, sur la période."),
        stat("Erreurs aw_app", [loki_target(f'sum(count_over_time({AW} {AW_ERR} {R})) or vector(0)', instant=True)],
             grid(17, y, 3, 4), thresholds=[{"color": "green", "value": None}, {"color": "orange", "value": 1},
                                             {"color": "red", "value": 20}], color_mode="background"),
        stat("Requêtes HTTPS", [loki_target(f'sum(count_over_time({AW_NGX} {R}))', instant=True)], grid(20, y, 4, 4),
             desc="Requêtes nginx vers auctionwatcher.grigou.fr (logs JSON, après déploiement de la conf nginx)."),
    ]
    y += 4
    panels += [
        timeseries("CPU", [prom_target(f'sum by (name) (rate(container_cpu_usage_seconds_total{N}[$__rate_interval]))',
                                       "{{name}}")], grid(0, y, 8, 8), unit="percentunit",
                   desc="Limite : 1 cœur par conteneur (cpus: 1.0)."),
        timeseries("Mémoire / limite", [
            prom_target(f'sum by (name) (container_memory_rss{N})', "{{name}}"),
            prom_target(f'max by (name) (container_spec_memory_limit_bytes{N})', "limite {{name}}", ref="B")],
            grid(8, y, 8, 8), unit="bytes", fill=0,
            desc="RSS comparée à mem_limit (1 Go pour aw_app, 768 Mo pour aw_db)."),
        timeseries("Réseau", [
            prom_target(f'sum by (name) (rate(container_network_receive_bytes_total{N}[$__rate_interval]))',
                        "reçu {{name}}"),
            prom_target(f'sum by (name) (rate(container_network_transmit_bytes_total{N}[$__rate_interval]))',
                        "envoyé {{name}}", ref="B")], grid(16, y, 8, 8), unit="Bps"),
    ]
    y += 8

    panels.append(row("Collecte et calculs", y)); y += 1
    panels += [
        timeseries("Mises à jour du collecteur", [loki_target(
            f'sum(count_over_time({AW} |= "Nouvelles données du collecteur" {I}))', "mises à jour")],
            grid(0, y, 8, 8), draw="bars", fill=80, interval="15m",
            desc="Chaque barre = nombre d'imports reçus du collecteur. Un trou = le PC ne collecte plus."),
        timeseries("Durée du calcul des données par maison", [loki_target(
            f'max by (house) (max_over_time({AW} {AW_CALC} | unwrap dur {I}))', "maison {{house}}")],
            grid(8, y, 8, 8), unit="s", interval="15m", overrides=AW_HOUSES,
            desc="Temps pour assembler les données complètes d'une maison (110 = Alliance, 113 = Horde)."),
        timeseries("Clients WebSocket et diffusions", [
            loki_target(f'max(max_over_time({AW} {AW_CLIENTS} | unwrap clients {I}))', "clients connectés"),
            loki_target(f'sum(count_over_time({AW} |= "Broadcast" {I}))', "diffusions", ref="B")],
            grid(16, y, 8, 8), interval="15m"),
    ]
    y += 8

    panels.append(row("Trafic du site (nginx, logs JSON — se remplit après déploiement de la conf nginx)", y)); y += 1
    panels += [
        timeseries("Requêtes par statut", [loki_target(
            f'sum by (status) (count_over_time({AW_NGX} {I}))', "{{status}}")],
            grid(0, y, 8, 8), stack=True, draw="bars", fill=80, interval="15m"),
        timeseries("Temps de réponse (p95) par route", [loki_target(
            f'quantile_over_time(0.95, {AW_NGX} | uri =~ "/api/.*" | label_format route="{{{{regexReplaceAll \\"/[0-9]+\\" .uri \\"/:id\\"}}}}" | unwrap request_time {I}) by (route)',
            "{{route}}")], grid(8, y, 8, 8), unit="s", interval="15m"),
        timeseries("Connexions (login) par statut", [loki_target(
            f'sum by (status) (count_over_time({AW_NGX} | uri = "/api/auth/login" {I}))', "{{status}}")],
            grid(16, y, 8, 8), stack=True, draw="bars", fill=80, interval="1h",
            desc="401 = mauvais identifiants, 429/503 = limitation anti force brute."),
    ]
    y += 8
    panels += [
        bars("Routes les plus appelées", loki_target(
            f'topk(15, sum by (uri) (count_over_time({AW_NGX} | uri =~ "/api/.*" {R})))', instant=True),
             "uri", grid(0, y, 12, 9)),
        bars("Adresses IP les plus actives", loki_target(
            f'topk(15, sum by (remote_addr) (count_over_time({AW_NGX} {R})))', instant=True),
             "remote_addr", grid(12, y, 12, 9), desc="Site privé : on doit surtout voir les IP des utilisateurs invités."),
    ]
    y += 9

    panels.append(row("Erreurs et journaux", y)); y += 1
    panels += [
        timeseries("Lignes d'erreur par catégorie", [loki_target(
            f'sum by (tag) (count_over_time({AW} {AW_ERR} | regexp "^\\\\[(?P<tag>[A-Z]+)\\\\]" {I}))', "{{tag}}")],
            grid(0, y, 12, 8), stack=True, draw="bars", fill=80, interval="1h",
            desc="Catégorie = préfixe du message ([DB], [WS], [HTTP], [BNET], [ERR]…)."),
        timeseries("Activité des logs par catégorie", [loki_target(
            f'sum by (tag) (count_over_time({AW} | regexp "^\\\\[(?P<tag>[A-Z]+)\\\\]" {I}))', "{{tag}}")],
            grid(12, y, 12, 8), stack=True, draw="bars", fill=80, interval="1h"),
    ]
    y += 8
    panels += [
        logs_panel("Erreurs aw_app", f'{AW} {AW_ERR}', grid(0, y, 12, 10)),
        logs_panel("Erreurs PostgreSQL (aw_db)", f'{AWDB} |~ "(ERROR|FATAL|PANIC|WARNING):"', grid(12, y, 12, 10)),
    ]
    y += 10
    panels.append(logs_panel("Journaux aw_app (hors connexions au pool)",
                             f'{AW} != "Nouvelle connexion au pool" |~ "(?i)$search"', grid(0, y, 24, 12)))

    search_var = {"name": "search", "label": "Filtre logs (regex)", "type": "textbox", "query": "", "hide": 0,
                  "current": {"text": "", "value": ""}}
    return {
        "uid": "auctionwatcher", "title": "AuctionWatcher", "tags": ["auctionwatcher", "loki", "cadvisor"],
        "timezone": "browser", "schemaVersion": 39, "editable": True, "refresh": "1m",
        "time": {"from": "now-24h", "to": "now"},
        "templating": {"list": [ds_var("prometheus", "Prometheus", "prometheus"), ds_var("loki", "Loki", "loki"),
                                search_var]},
        "annotations": {"list": []}, "panels": panels,
        "links": [{"title": "Conteneurs Docker", "type": "link", "url": "/d/docker-containers?var-container=aw_app&var-container=aw_db",
                   "icon": "dashboard"}],
        "description": "AuctionWatcher (auctionwatcher.grigou.fr) : santé des conteneurs, collecte, trafic nginx "
                       "et erreurs, à partir de cAdvisor et des logs Loki.",
    }


# ---------------------------------------------------------------------------
# Dashboard 5: AuctionWatcher clients (nginx aw_json logs)
# ---------------------------------------------------------------------------
AWC = ('{container="grigou_nginx", stream="stdout"} |= "auctionwatcher.grigou.fr" | json | __error__ = ""'
       ' | host = "auctionwatcher.grigou.fr" | remote_addr =~ "$ip" | session =~ "$session" | user =~ "$user"')
DEVICE = ('| label_format device=`{{ $ua := ToLower .user_agent }}{{ if or (contains "bot" $ua) (contains "crawl" $ua)'
          ' (contains "spider" $ua) (contains "curl" $ua) (contains "python" $ua) (contains "go-http" $ua) }}robot'
          '{{ else if or (contains "mobile" $ua) (contains "android" $ua) (contains "iphone" $ua) (contains "ipad" $ua) }}'
          'mobile{{ else if eq $ua "" }}inconnu{{ else }}ordinateur{{ end }}`')
BROWSER = ('| label_format browser=`{{ if contains "Edg/" .user_agent }}Edge{{ else if contains "Firefox/" .user_agent }}'
           'Firefox{{ else if contains "Chrome/" .user_agent }}Chrome{{ else if contains "Safari/" .user_agent }}Safari'
           '{{ else }}autre{{ end }}`')
TS = '| label_format ts=`{{ __timestamp__ | unixEpoch }}`'
CL = "{{$client}}"


def client_bars(title, expr, pos, unit="short", desc="", decimals=None):
    t = loki_target(expr, CL, instant=True)
    b = bars(title, t, "x", pos, unit=unit, desc=desc)
    b["fieldConfig"]["defaults"]["displayName"] = "${__field.labels.$client}"
    if decimals is not None:
        b["fieldConfig"]["defaults"]["decimals"] = decimals
    return b


def pie(title, target, pos, desc=""):
    return {"type": "piechart", "title": title, "id": nid(), "gridPos": pos, "description": desc,
            "datasource": target["datasource"], "targets": [target],
            "fieldConfig": {"defaults": {"unit": "short", "color": {"mode": "palette-classic"}}, "overrides": []},
            "options": {"reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False},
                        "pieType": "donut", "legend": {"displayMode": "table", "placement": "right",
                                                       "values": ["value", "percent"], "showLegend": True},
                        "tooltip": {"mode": "single"}}}


def aw_clients_dashboard():
    R = "[$__range]"
    I = "[$__interval]"
    panels = []
    y = 0
    panels.append(row("Vue d'ensemble (période sélectionnée)", y)); y += 1
    panels += [
        stat("Requêtes", [loki_target(f'sum(count_over_time({AWC} {R}))', instant=True)], grid(0, y, 4, 4)),
        stat("Clients uniques", [loki_target(f'count(sum by ($client) (count_over_time({AWC} {R})))', instant=True)],
             grid(4, y, 4, 4), desc="Nombre de valeurs distinctes du critère « Regrouper par » (IP, session ou utilisateur)."),
        stat("Sessions uniques", [loki_target(
            f'count(sum by (session) (count_over_time({AWC} | session != "" {R})))', instant=True)], grid(8, y, 4, 4),
             desc="Jetons de session distincts (un par connexion / appareil)."),
        stat("Erreurs 4xx / 5xx", [loki_target(f'sum(count_over_time({AWC} | status >= 400 {R})) or vector(0)',
                                               instant=True)], grid(12, y, 4, 4),
             thresholds=[{"color": "green", "value": None}, {"color": "orange", "value": 1}]),
        stat("Données envoyées", [loki_target(f'sum(sum_over_time({AWC} | unwrap bytes {R}))', instant=True)],
             grid(16, y, 4, 4), unit="bytes"),
        stat("Connexions WebSocket", [loki_target(f'sum(count_over_time({AWC} | uri = "/ws" {R})) or vector(0)',
                                                  instant=True)], grid(20, y, 4, 4),
             desc="Connexions WebSocket terminées sur la période (nginx logge une connexion à sa fermeture)."),
    ]
    y += 4

    panels.append(row("Par client", y)); y += 1
    panels.append(timeseries("Requêtes par client", [loki_target(
        f'topk(10, sum by ($client) (count_over_time({AWC} {I})))', CL)], grid(0, y, 24, 8), stack=True,
        draw="bars", fill=80, interval="5m"))
    y += 8
    panels += [
        client_bars("Requêtes", f'topk(15, sum by ($client) (count_over_time({AWC} {R})))', grid(0, y, 8, 9)),
        client_bars("Données envoyées", f'topk(15, sum by ($client) (sum_over_time({AWC} | unwrap bytes {R})))',
                    grid(8, y, 8, 9), unit="bytes"),
        client_bars("Temps de réponse p95", f'topk(15, quantile_over_time(0.95, {AWC} | uri != "/ws" | unwrap request_time {R}) by ($client))',
                    grid(16, y, 8, 9), unit="s", decimals=3, desc="Hors WebSocket (dont la durée est celle de la connexion)."),
    ]
    y += 9
    panels += [
        client_bars("Erreurs 4xx / 5xx", f'topk(15, sum by ($client) (count_over_time({AWC} | status >= 400 {R})))',
                    grid(0, y, 8, 9)),
        client_bars("Première requête", f'min by ($client) (min_over_time({AWC} {TS} | unwrap ts {R})) * 1000',
                    grid(8, y, 8, 9), unit="dateTimeAsLocal", desc="Première requête vue sur la période affichée."),
        client_bars("Dernière requête", f'max by ($client) (max_over_time({AWC} {TS} | unwrap ts {R})) * 1000',
                    grid(16, y, 8, 9), unit="dateTimeFromNow"),
    ]
    y += 9

    panels.append(row("Appareils et navigateurs", y)); y += 1
    panels += [
        pie("Requêtes par type d'appareil", loki_target(
            f'sum by (device) (count_over_time({AWC} {DEVICE} {R}))', "{{device}}", instant=True), grid(0, y, 8, 8),
            desc="Déduit du User-Agent : mobile, ordinateur ou robot."),
        pie("Requêtes par navigateur", loki_target(
            f'sum by (browser) (count_over_time({AWC} {BROWSER} {R}))', "{{browser}}", instant=True), grid(8, y, 8, 8)),
        pie("Clients par type d'appareil", loki_target(
            f'count by (device) (sum by (device, $client) (count_over_time({AWC} {DEVICE} {R})))', "{{device}}",
            instant=True), grid(16, y, 8, 8)),
    ]
    y += 8

    panels.append(row("Routes", y)); y += 1
    panels += [
        timeseries("Requêtes par route", [loki_target(
            f'sum by (uri) (count_over_time({AWC} {I}))', "{{uri}}")], grid(0, y, 12, 8), stack=True, draw="bars",
            fill=80, interval="5m"),
        timeseries("Temps de réponse p95 par route", [loki_target(
            f'quantile_over_time(0.95, {AWC} | uri != "/ws" | unwrap request_time {I}) by (uri)', "{{uri}}")],
            grid(12, y, 12, 8), unit="s", interval="5m"),
    ]
    y += 8
    route_client = loki_target(f'topk(20, sum by (uri, $client) (count_over_time({AWC} {R})))',
                               "{{uri}} — " + CL, instant=True)
    rc = bars("Requêtes par route et par client", route_client, "uri", grid(0, y, 24, 10))
    rc["fieldConfig"]["defaults"]["displayName"] = "${__field.labels.uri} — ${__field.labels.$client}"
    panels.append(rc)
    y += 10

    panels.append(row("Sécurité et erreurs", y)); y += 1
    panels += [
        timeseries("Tentatives de connexion par IP et statut", [loki_target(
            f'sum by (remote_addr, status) (count_over_time({AWC} | uri = "/api/auth/login" {I}))',
            "{{remote_addr}} ({{status}})")], grid(0, y, 12, 8), stack=True, draw="bars", fill=80, interval="1h",
            desc="200 = connexion réussie, 401 = mauvais identifiants, 503 = bloqué par la limite anti force brute."),
        timeseries("Erreurs 4xx / 5xx par client", [loki_target(
            f'sum by ($client, status) (count_over_time({AWC} | status >= 400 {I}))', CL + " ({{status}})")],
            grid(12, y, 12, 8), stack=True, draw="bars", fill=80, interval="1h"),
    ]
    y += 8

    panels.append(row("WebSocket (mises à jour en direct)", y)); y += 1
    panels += [
        client_bars("Connexions WebSocket par client", f'topk(15, sum by ($client) (count_over_time({AWC} | uri = "/ws" {R})))',
                    grid(0, y, 12, 8)),
        client_bars("Temps passé connecté (WebSocket)", f'topk(15, sum by ($client) (sum_over_time({AWC} | uri = "/ws" | unwrap request_time {R})))',
                    grid(12, y, 12, 8), unit="s", desc="Somme des durées des connexions WebSocket fermées sur la période."),
    ]
    y += 8
    panels.append(logs_panel("Requêtes (filtrées)", AWC, grid(0, y, 24, 12)))

    def textbox(name, label):
        return {"name": name, "label": label, "type": "textbox", "query": ".*", "hide": 0,
                "current": {"text": ".*", "value": ".*"}}
    client_var = {"name": "client", "label": "Regrouper par", "type": "custom", "hide": 0, "multi": False,
                  "includeAll": False, "query": "IP : remote_addr,Session : session,Utilisateur : user",
                  "current": {"text": "IP", "value": "remote_addr"},
                  "options": [{"text": "IP", "value": "remote_addr", "selected": True},
                              {"text": "Session", "value": "session", "selected": False},
                              {"text": "Utilisateur", "value": "user", "selected": False}]}
    return {
        "uid": "auctionwatcher-clients", "title": "AuctionWatcher – Clients", "tags": ["auctionwatcher", "loki", "nginx"],
        "timezone": "browser", "schemaVersion": 39, "editable": True, "refresh": "1m",
        "time": {"from": "now-24h", "to": "now"},
        "templating": {"list": [ds_var("loki", "Loki", "loki"), client_var, textbox("ip", "IP (regex)"),
                                textbox("session", "Session (regex)"), textbox("user", "Utilisateur (regex)")]},
        "annotations": {"list": []}, "panels": panels,
        "links": [{"title": "AuctionWatcher", "type": "link", "url": "/d/auctionwatcher", "icon": "dashboard"}],
        "description": "Requêtes d'auctionwatcher.grigou.fr par client (IP, session, utilisateur), appareil, route, "
                       "erreurs et WebSocket, d'après les logs nginx (format aw_json).",
    }


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name, d in [("grigou-traffic.json", traffic_dashboard()), ("grigou-activity.json", activity_dashboard()),
                    ("docker-containers.json", containers_dashboard()),
                    ("auctionwatcher.json", auctionwatcher_dashboard()),
                    ("auctionwatcher-clients.json", aw_clients_dashboard())]:
        (OUT / name).write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
        print("written", OUT / name, len(d["panels"]), "panels")
