/* =========================================================
   AI 비서실 통합 관제탑 — app.js (v2)
   3개 뷰: ① 9대 트랙 현황 ② 스킬 단축키 ③ 세컨드 브레인
   - data/status.json · data/skills.json · data/brain.json 을 읽어 그립니다.
   - 체크 상태만 브라우저(localStorage)에 저장됩니다.
   - 공개 저장소 배포를 전제로 하므로 개인정보를 담지 않습니다.
   ========================================================= */
(function () {
  "use strict";

  var STORE_KEY = "execdash.v1.checks";
  var VIEW_KEY = "execdash.v2.view";
  var TRACK_KEY = "execdash.v3.track";
  var ACT_KEY = "execdash.v4.actions";
  var DRAFT_KEY = "execdash.v4.drafts";
  var TZ = "Asia/Seoul";
  var WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
  var VIEWS = ["tracks", "crisis", "skills", "brain", "experiences"];

  var STATUS = {
    active: { label: "가동 중", cls: "ok", icon: "●" },
    waiting: { label: "대기", cls: "wait", icon: "◔" },
    blocked: { label: "확인 필요", cls: "block", icon: "!" },
    paused: { label: "일시정지", cls: "pause", icon: "❚❚" },
    done: { label: "완료", cls: "done", icon: "✓" }
  };

  var CAT_ACCENT = {
    work: "#8b94a7",
    content: "#ff7a9c",
    invest: "#5b8cff",
    realestate: "#43c69a",
    study: "#ff6b5b",
    money: "#3fd0d4",
    prizes: "#ffb347",
    family: "#9d8bff"
  };

  var OWNER_LABEL = { main: "차차차", sub: "Claude Worker", both: "공동" };

  var statusData = null;
  var crisisData = null;
  var skillsData = null;
  var brainData = null;

  var state = {
    view: "tracks",
    track: "all",
    role: "all",
    skillCat: "all",
    skillQ: "",
    brainCat: "all",
    brainQ: ""
  };

  var localChecks = readMap(STORE_KEY);
  var localActions = readMap(ACT_KEY);
  var localDrafts = readMap(DRAFT_KEY);
  var scrollMemo = {};

  /* ---------- 저장소 ---------- */
  function readMap(key) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writeMap(key, obj) {
    try {
      localStorage.setItem(key, JSON.stringify(obj));
    } catch (e) {
      /* 저장 공간이 막혀 있어도 화면은 계속 동작합니다. */
    }
  }

  function writeStore() {
    writeMap(STORE_KEY, localChecks);
  }

  function checkKey(trackId, itemId) {
    return trackId + ":" + itemId;
  }

  function isChecked(track, item) {
    var key = checkKey(track.id, item.id);
    if (Object.prototype.hasOwnProperty.call(localChecks, key)) return !!localChecks[key];
    return !!item.done;
  }

  /* ---------- 시간 ---------- */
  function kstParts(date) {
    var fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      weekday: "short"
    });
    var out = {};
    fmt.formatToParts(date).forEach(function (p) {
      out[p.type] = p.value;
    });
    if (out.hour === "24") out.hour = "00";
    return out;
  }

  function dayNumber(parts) {
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86400000;
  }

  function fmtWhen(iso, fallbackLabel) {
    if (!iso) return fallbackLabel || "예정 없음";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return fallbackLabel || iso;
    var t = kstParts(d);
    var now = kstParts(new Date());
    var diff = Math.round(dayNumber(t) - dayNumber(now));
    var hm = t.hour + ":" + t.minute;
    var wd = WEEKDAYS[new Date(Date.UTC(Number(t.year), Number(t.month) - 1, Number(t.day))).getUTCDay()];
    if (diff === 0) return "오늘 " + hm;
    if (diff === 1) return "내일 " + hm;
    if (diff === -1) return "어제 " + hm;
    if (diff > 1 && diff < 7) return Number(t.month) + "/" + Number(t.day) + "(" + wd + ") " + hm;
    if (diff < -1 && diff > -7) return "지난 " + wd + " " + hm;
    return Number(t.month) + "월 " + Number(t.day) + "일(" + wd + ") " + hm;
  }

  function fmtStamp(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    var t = kstParts(d);
    return Number(t.month) + "/" + Number(t.day) + " " + t.hour + ":" + t.minute;
  }

  function fmtDay(iso) {
    if (!iso) return "";
    var d = new Date(iso + "T00:00:00+09:00");
    if (isNaN(d.getTime())) return iso;
    var t = kstParts(d);
    return Number(t.month) + "/" + Number(t.day);
  }

  /* ---------- 유틸 ---------- */
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function el(id) {
    return document.getElementById(id);
  }

  function toast(message) {
    var node = el("toast");
    if (!node) return;
    node.textContent = message;
    node.classList.add("show");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () {
      node.classList.remove("show");
    }, 2100);
  }

  function copyText(text, okMessage, failMessage) {
    var done = function () {
      toast(okMessage || "복사했습니다");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {
        legacyCopy(text) ? done() : toast(failMessage || "복사가 막혔습니다. 길게 눌러 복사해 주세요.");
      });
    } else if (legacyCopy(text)) {
      done();
    } else {
      toast(failMessage || "복사가 막혔습니다. 길게 눌러 복사해 주세요.");
    }
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  function hl(text, query) {
    var safe = esc(text);
    var needle = (query || "").trim();
    if (!needle) return safe;
    var hay = safe.toLowerCase();
    var n = esc(needle).toLowerCase();
    if (!n) return safe;
    var out = "";
    var i = 0;
    while (true) {
      var at = hay.indexOf(n, i);
      if (at < 0) {
        out += safe.slice(i);
        break;
      }
      out += safe.slice(i, at) + "<mark>" + safe.substr(at, n.length) + "</mark>";
      i = at + n.length;
    }
    return out;
  }

  /* =========================================================
     ① 9대 트랙 — 집계
     ========================================================= */
  function itemsFor(track) {
    if (state.role === "all") return track.checklist.slice();
    return track.checklist.filter(function (item) {
      return (item.role || "main") === state.role;
    });
  }

  function statsFor(track) {
    var items = itemsFor(track);
    var done = items.filter(function (item) {
      return isChecked(track, item);
    }).length;
    return { total: items.length, done: done, pct: items.length ? Math.round((done / items.length) * 100) : 0 };
  }

  function totals() {
    var sum = { done: 0, total: 0 };
    statusData.tracks.forEach(function (track) {
      var s = statsFor(track);
      sum.done += s.done;
      sum.total += s.total;
    });
    sum.pct = sum.total ? Math.round((sum.done / sum.total) * 100) : 0;
    return sum;
  }

  function countByStatus() {
    var out = { active: 0, waiting: 0, blocked: 0, paused: 0, done: 0 };
    statusData.tracks.forEach(function (t) {
      if (out[t.status] != null) out[t.status] += 1;
    });
    return out;
  }

  function trackById(id) {
    if (!statusData) return null;
    for (var i = 0; i < statusData.tracks.length; i++) {
      if (statusData.tracks[i].id === id) return statusData.tracks[i];
    }
    return null;
  }

  /* =========================================================
     헤더 · 탭
     ========================================================= */
  function renderHeader() {
    if (statusData) {
      el("app-title").textContent = statusData.meta.title || "AI 비서실 통합 관제탑";
      el("app-sub").textContent = statusData.meta.subtitle || "";
      el("sync-time").textContent = fmtStamp(statusData.meta.generated_at);
      el("privacy-note").textContent = statusData.meta.privacy_notice || "";
      el("foot-build").textContent = "status.json · " + fmtStamp(statusData.meta.generated_at);
    }
  }

  function renderRoles() {
    if (!statusData) return;
    var host = el("roles");
    host.innerHTML = ["main", "sub"]
      .map(function (key) {
        var r = statusData.roles[key] || {};
        return (
          '<div class="role ' + key + '">' +
          '<span class="role-badge">' + esc(r.kind || key) + "</span>" +
          '<span class="role-name">' + esc(r.name || "") + "</span>" +
          '<span class="role-desc">' + esc(r.summary || "") + "</span>" +
          "</div>"
        );
      })
      .join("");
  }

  function renderTabCounts() {
    el("tab-count-tracks").textContent = statusData ? statusData.tracks.length : "—";
    el("tab-count-crisis").textContent =
      crisisData && crisisData.market_log && crisisData.market_log.entries
        ? crisisData.market_log.entries.length
        : "—";
    el("tab-count-skills").textContent = skillsData ? skillsData.skills.length : "—";
    el("tab-count-brain").textContent = brainData ? brainData.entries.length : "—";
    el("tab-count-experiences").textContent = expData ? expData.items.length : "—";
  }

  function setView(name, opts) {
    if (VIEWS.indexOf(name) < 0) name = "tracks";
    opts = opts || {};
    if (state.view !== name) scrollMemo[state.view] = window.scrollY;

    state.view = name;
    VIEWS.forEach(function (v) {
      var panel = el("view-" + v);
      var tab = el("tab-" + v);
      var on = v === name;
      if (panel) panel.hidden = !on;
      if (tab) {
        tab.setAttribute("aria-selected", on ? "true" : "false");
        tab.tabIndex = on ? 0 : -1;
        tab.classList.toggle("active", on);
      }
    });

    try {
      localStorage.setItem(VIEW_KEY, name);
    } catch (e) {
      /* 무시 */
    }
    if (history.replaceState) {
      history.replaceState(null, "", "#" + name + (name === "tracks" && state.track !== "all" ? "/" + state.track : ""));
    }

    if (opts.scroll !== false) {
      var y = scrollMemo[name] || 0;
      window.scrollTo({ top: y, behavior: "auto" });
    }
    if (name === "crisis" && crisisData) renderCrisis();
    if (name === "skills" && skillsData) renderSkills();
    if (name === "brain" && brainData) renderBrain();
    if (name === "experiences" && expData) renderExperiences();
  }

  /* =========================================================
     ① 9대 트랙 — 진행률·필터·카드
     ========================================================= */
  function renderProgress() {
    if (!statusData) return;
    var track = state.track === "all" ? null : trackById(state.track);
    var t = track ? statsFor(track) : totals();
    el("overall-pct").textContent = t.pct + "%";
    el("overall-bar").style.width = t.pct + "%";
    el("overall-bar-wrap").setAttribute("aria-valuenow", String(t.pct));

    var roleName = state.role === "all" ? "전체 담당" : (statusData.roles[state.role] || {}).name || state.role;
    var parts;
    if (track) {
      var f = trackFacts(track);
      parts = [roleName, "체크 " + t.done + "/" + t.total + "항목", statusMeta(track).label, "추적 " + f.items + "건"];
      if (f.open) parts.push("미결 " + f.open);
    } else {
      var c = countByStatus();
      parts = [roleName, "체크 " + t.done + "/" + t.total + "항목", "가동 " + c.active, "대기 " + c.waiting];
      if (c.blocked) parts.push("확인 필요 " + c.blocked);
    }
    el("overall-title").textContent = track ? track.name + " 진행률" : "전체 진행률";
    el("overall-meta").textContent = parts.join(" · ");
  }

  function statusMeta(track) {
    return STATUS[track.status] || { label: track.status || "—", cls: "pause", icon: "•" };
  }

  function trackFacts(track) {
    return {
      items: (track.tracking_items || []).length,
      open: (track.open_questions || []).length
    };
  }

  /* 트랙 선택 버튼 — 가로 스크롤 없이 7개(+전체)가 전부 보이는 그리드 */
  function renderPicker() {
    if (!statusData) return;
    var host = el("track-filters");
    if (!host) return;
    var total = totals();
    var chips = [
      {
        id: "all",
        icon: "◎",
        name: "전체 보기",
        meta: statusData.tracks.length + "개 트랙 · 체크 " + total.done + "/" + total.total,
        tone: "info",
        accent: "#9fb6ff"
      }
    ].concat(
      statusData.tracks.map(function (t) {
        var f = trackFacts(t);
        var s = statusMeta(t);
        return {
          id: t.id,
          icon: t.icon,
          name: t.name,
          meta: s.label + " · 추적 " + f.items + "건",
          tone: s.cls,
          accent: t.accent || "#5b8cff"
        };
      })
    );

    host.innerHTML = chips
      .map(function (c) {
        var on = state.track === c.id;
        return (
          '<button type="button" class="tbtn' + (on ? " is-active" : "") + '"' +
          ' role="tab" data-track="' + esc(c.id) + '" aria-selected="' + (on ? "true" : "false") + '"' +
          ' style="--accent:' + esc(c.accent) + '">' +
            '<span class="tbtn-ico" aria-hidden="true">' + esc(c.icon) + "</span>" +
            '<span class="tbtn-text">' +
              '<span class="tbtn-name">' + esc(c.name) + "</span>" +
              '<span class="tbtn-meta"><i class="dot ' + esc(c.tone) + '" aria-hidden="true"></i>' + esc(c.meta) + "</span>" +
            "</span>" +
          "</button>"
        );
      })
      .join("");
  }

  function renderFilters() {
    renderPicker();
  }

  function setTrack(id, opts) {
    opts = opts || {};
    if (id !== "all" && !trackById(id)) id = "all";
    state.track = id;
    if (id === "all") state.role = "all";
    try {
      localStorage.setItem(TRACK_KEY, id);
    } catch (e) {
      /* 무시 */
    }
    renderPicker();
    renderProgress();
    renderAlerts();
    renderTracks();
    if (history.replaceState) {
      var hash = "#" + state.view + (state.view === "tracks" && id !== "all" ? "/" + id : "");
      history.replaceState(null, "", hash);
    }
    if (id !== "all" && opts.scroll !== false) {
      var host = el("track-detail");
      if (host) host.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function setRole(id) {
    state.role = id;
    renderProgress();
    renderTracks();
  }

  function renderRoleChips() {
    var roles = [{ id: "all", label: "담당 전체" }];
    ["main", "sub"].forEach(function (key) {
      var r = (statusData.roles || {})[key] || {};
      roles.push({ id: key, label: r.name || key });
    });
    return (
      '<div class="chip-row chip-row-role" role="group" aria-label="담당 선택">' +
      roles
        .map(function (r) {
          var on = state.role === r.id;
          return (
            '<button type="button" class="chip" data-role="' + esc(r.id) + '" aria-pressed="' + (on ? "true" : "false") + '">' +
            esc(r.label) +
            "</button>"
          );
        })
        .join("") +
      "</div>"
    );
  }

  function badge(status) {
    var s = STATUS[status] || { label: status || "—", cls: "pause" };
    return '<span class="badge ' + s.cls + '">' + esc(s.label) + "</span>";
  }

  function renderRunBox(kind, run) {
    var label = kind === "next" ? "다음 스케줄" : "최근 실행";
    var when = fmtWhen(run && run.at, run && run.at ? null : (run && run.label));
    var showWhat = run && run.at && run.label ? run.label : "";
    return (
      '<div class="run-box ' + kind + '">' +
      '<div class="run-label">' + label + "</div>" +
      '<div class="run-time">' + esc(when) + "</div>" +
      (showWhat ? '<div class="run-what">' + esc(showWhat) + "</div>" : "") +
      "</div>"
    );
  }

  function renderOwners(track) {
    var out = [];
    ["main", "sub"].forEach(function (key) {
      var list = (track.owners || {})[key] || [];
      if (!list.length) return;
      var role = (statusData.roles || {})[key] || {};
      out.push(
        '<div class="owner ' + key + '">' +
          "<h4>" + esc(role.name || key) + "</h4>" +
          "<ul>" + list.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" +
        "</div>"
      );
    });
    return out.length ? '<div class="owners">' + out.join("") + "</div>" : "";
  }

  function renderChecks(track) {
    var items = itemsFor(track);
    if (!items.length) {
      return '<p class="card-note">이 담당의 체크 항목이 아직 없습니다.</p>';
    }
    var roleLabel = function (role) {
      if (state.role !== "all") return "";
      if (role !== "sub") return "";
      var r = (statusData.roles || {}).sub || {};
      return '<span class="role-pill">' + esc(r.kind || "Sub") + "</span>";
    };
    return (
      '<ul class="checks">' +
      items.map(function (item) {
        var checked = isChecked(track, item);
        var role = item.role || "main";
        return (
          "<li>" +
          '<label class="check' + (checked ? " done" : "") + '">' +
          '<input type="checkbox" data-check="' + esc(track.id + ":" + item.id) + '"' +
          (checked ? " checked" : "") + ">" +
          '<span class="check-text">' + esc(item.text) + "</span>" +
          roleLabel(role) +
          "</label>" +
          "</li>"
        );
      }).join("") +
      "</ul>"
    );
  }

  function renderLinks(track) {
    var links = track.links || [];
    if (!links.length) return "";
    return (
      '<div class="section"><h3 class="section-title">바로가기</h3><div class="links">' +
      links
        .map(function (l) {
          return '<a class="link-btn" href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer">' + esc(l.label) + "</a>";
        })
        .join("") +
      "</div></div>"
    );
  }

  function renderCommands(track) {
    var cmd = track.commands || {};
    if (!cmd.main && !cmd.sub) return "";
    var mainName = ((statusData.roles || {}).main || {}).name || "차차차";
    var subName = ((statusData.roles || {}).sub || {}).name || "클로드 워커";
    var out = [];

    if (cmd.main) {
      out.push(
        '<button type="button" class="cmd-btn" data-cmd="' + esc(track.id) + ':main">' +
          '<span class="cmd-ico" aria-hidden="true">▶</span>' +
          '<span class="cmd-who">' + esc(mainName) + "</span>" +
          "<span>실행 명령</span>" +
          '<span class="cmd-tail">복사 ⧉</span>' +
        "</button>"
      );
    }
    if (cmd.sub) {
      out.push(
        '<button type="button" class="cmd-btn sub" data-cmd="' + esc(track.id) + ':sub">' +
          '<span class="cmd-ico" aria-hidden="true">⚙</span>' +
          '<span class="cmd-who">' + esc(subName) + "</span>" +
          "<span>작업 지시</span>" +
          '<span class="cmd-tail">복사 ⧉</span>' +
        "</button>"
      );
    }
    var preview = cmd.main || cmd.sub || "";
    return (
      '<div class="section"><h3 class="section-title">실행</h3><div class="cmd-row">' +
      out.join("") +
      '<p class="cmd-preview" data-preview="' + esc(track.id) + '">' + esc(preview) + "</p>" +
      "</div></div>"
    );
  }

  function fmtManwon(value) {
    var n = Number(value);
    if (!isFinite(n)) n = 0;
    var rounded = Math.round(n * 10) / 10;
    var text = rounded % 1 === 0 ? String(Math.round(rounded)) : String(rounded);
    return text + "만 원";
  }

  function resellChipFor(track) {
    var r = track && track.resell;
    if (!r) return "";
    var m = r.month || {};
    var t = r.totals || {};
    var cur = r.current || [];
    var state = cur.length ? cur[0].stage : "없음";
    return (
      '<div class="ov-resell">🏷️ 이번 달 ' + esc(m.deals_done || 0) + "건 · 누적 " +
      esc(fmtManwon(t.net_profit_manwon)) + " · 진행 중 " + esc(state) + "</div>"
    );
  }

  function renderOverviewCard(track) {
    var s = statsFor(track);
    var f = trackFacts(track);
    var st = statusMeta(track);
    var all = (track.tracking_items || []).slice();
    var prio = { warn: 0, wait: 1, info: 2, ok: 3 };
    all.sort(function (a, b) {
      var pa = prio[a.tone] == null ? 9 : prio[a.tone];
      var pb = prio[b.tone] == null ? 9 : prio[b.tone];
      return pa - pb;
    });
    var items = all.slice(0, 3);
    var nxt = fmtWhen(track.next_run && track.next_run.at, track.next_run && track.next_run.label);
    var rn = nextRoadItem(track);
    var roadChip = rn && rn.start
      ? '<div class=ov-road>🚀 다음 카드 ' + esc(ddayLabel(rn.start)) + " · " + esc(rn.start) + "</div>"
      : "";
    var resellChip = resellChipFor(track);
    return (
      '<article class="ov-card" data-open="' + esc(track.id) + '"' +
        ' style="--accent:' + esc(track.accent || "#5b8cff") + '"' +
        ' tabindex="0" role="button" aria-label="' + esc(track.name) + ' 상세 보기">' +
        '<div class="ov-head">' +
          '<span class="ov-ico" aria-hidden="true">' + esc(track.icon) + "</span>" +
          '<div class="ov-titles">' +
            '<h3 class="ov-name"><span class="card-no">' + esc(track.no) + "</span>" + esc(track.name) + "</h3>" +
            '<p class="ov-tag">' + esc(track.tagline || "") + "</p>" +
          "</div>" +
          '<span class="badge ' + st.cls + '">' + esc(st.label) + "</span>" +
        "</div>" +
        '<p class="ov-summary">' + esc(track.summary || "") + "</p>" +
        '<ul class="ov-list">' +
          items
            .map(function (i) {
              var key = track.id + ":" + i.id;
              return (
                '<li>' +
                  '<button type="button" class="ov-item" data-act="jump" data-key="' + esc(key) + '"' +
                    ' aria-label="' + esc(i.title) + ' 바로 진행">' +
                    '<i class="dot ' + esc(i.tone || "info") + '" aria-hidden="true"></i>' +
                    '<span class="ov-list-name">' + esc(i.title) + "</span>" +
                    '<span class="ov-list-state">' + esc(i.status) + "</span>" +
                    '<span class="ov-item-go" aria-hidden="true">→</span>' +
                  "</button>" +
                "</li>"
              );
            })
            .join("") +
          (f.items > items.length ? '<li class="ov-more">외 ' + (f.items - items.length) + "건 더 추적 중</li>" : "") +
        "</ul>" +
        roadChip +
        resellChip +
        '<div class="ov-foot">' +
          '<span class="ov-next">다음 ' + esc(nxt) + "</span>" +
          '<span class="ov-counts">추적 ' + f.items + " · 미결 " + f.open + "</span>" +
        "</div>" +
        '<div class="ov-bar"><span style="width:' + (s.pct || 0) + '%" data-fill-for="' + esc(track.id) + '"></span></div>' +
        '<span class="ov-cta">상세 보기 <span aria-hidden="true">→</span></span>' +
      "</article>"
    );
  }

  function whoLabel(who) {
    if (who === "user") return "내 확인";
    if (who === "sub") return "워커";
    return "차차차";
  }

  /* =========================================================
     액션 카드 — 추적 항목 · 미결 사항 공통
     카드를 누르면 아래에 실행/답변 패널이 열립니다.
     ========================================================= */
  function actionKey(track, entry) {
    return track.id + ":" + entry.id;
  }

  function panelId(key) {
    return "ap-" + String(key).replace(/[^a-zA-Z0-9_-]/g, "-");
  }

  function actionEntries(track) {
    var out = [];
    (track.tracking_items || []).forEach(function (item) {
      if (!item || !item.id) return;
      out.push({ key: track.id + ":" + item.id, id: item.id, kind: "item", data: item });
    });
    (track.open_questions || []).forEach(function (q) {
      if (!q || !q.id) return;
      out.push({ key: track.id + ":" + q.id, id: q.id, kind: "question", data: q });
    });
    return out;
  }

  function actionEntry(track, id) {
    var list = actionEntries(track);
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function entryByKey(key) {
    var at = String(key).indexOf(":");
    if (at < 0) return null;
    var track = trackById(key.slice(0, at));
    if (!track) return null;
    return actionEntry(track, key.slice(at + 1));
  }

  function copyLabel(entry) {
    var d = entry.data || {};
    return d.action_title || d.title || d.text || "항목";
  }

  function isActionDone(key) {
    return !!localActions[key];
  }

  function renderActionPanel(entry) {
    var d = entry.data || {};
    var key = entry.key;
    var hasInput = !!d.input_placeholder;
    var hasPrompt = !!d.action_prompt;
    if (!hasInput && !hasPrompt && !d.action_url) return "";

    var label = d.action_label || (hasInput ? "답변 복사" : "문구 복사");
    var draft = localDrafts[key] || "";
    var done = isActionDone(key);

    var out = '<div class="action-panel" id="' + esc(panelId(key)) + '" role="region" aria-label="바로 실행 패널" hidden>';
    out += '<div class="ap-head"><span class="ap-title">바로 실행</span>' +
      '<span class="ap-step">' +
      (hasInput
        ? "답변을 적으면 ‘항목명 답변: 내용’ 형태로 복사됩니다"
        : "문구를 복사해 차차차에게 붙여 넣으면 바로 진행됩니다") +
      "</span></div>";

    if (hasPrompt) {
      out += '<p class="ap-prompt">' + esc(d.action_prompt) + "</p>";
    }

    if (hasInput) {
      out += '<label class="ap-field"><span class="ap-field-k">' + esc(d.input_label || "답변") + "</span>" +
        '<input type="text" class="ap-input" data-answer="' + esc(key) + '" value="' + esc(draft) + '"' +
        ' placeholder="' + esc(d.input_placeholder) + '" autocomplete="off" enterkeyhint="done"' +
        ' aria-label="' + esc(copyLabel(entry)) + ' 답변 입력"></label>';
    }

    out += '<div class="ap-actions">';
    out += '<button type="button" class="ap-btn primary" data-act="' + (hasInput ? "answer" : "copy") + '" data-key="' + esc(key) + '">' +
      esc(label) + ' <span aria-hidden="true">⧉</span></button>';
    if (hasInput && hasPrompt) {
      out += '<button type="button" class="ap-btn" data-act="copy" data-key="' + esc(key) + '">문구 복사 <span aria-hidden="true">⧉</span></button>';
    }
    if (d.action_url) {
      out += '<a class="ap-btn ghost" href="' + esc(d.action_url) + '" target="_blank" rel="noopener noreferrer">' +
        esc(d.action_url_label || "열기") + ' <span aria-hidden="true">↗</span></a>';
    }
    out += '<button type="button" class="ap-btn done' + (done ? " on" : "") + '" data-act="done" data-key="' + esc(key) + '">' +
      (done ? "완료 취소" : "완료로 표시") + "</button>";
    out += "</div></div>";
    return out;
  }

  function renderTItem(track, item) {
    var key = track.id + ":" + item.id;
    var entry = { key: key, id: item.id, kind: "item", data: item };
    var panel = renderActionPanel(entry);
    var done = isActionDone(key);
    var ctaLabel = item.action_label || "누르면 진행";

    return (
      '<li class="titem tone-' + esc(item.tone || "info") + (done ? " is-done" : "") + '" data-key="' + esc(key) + '">' +
        '<button type="button" class="titem-tap" data-act="toggle" data-key="' + esc(key) + '"' +
          ' aria-expanded="false" aria-controls="' + esc(panelId(key)) + '">' +
          '<span class="titem-top">' +
            '<span class="titem-kind">' + esc(item.kind || "항목") + "</span>" +
            '<span class="titem-title">' + esc(item.title) + "</span>" +
            '<span class="titem-state">' + esc(item.status) + "</span>" +
          "</span>" +
          (item.detail ? '<span class="titem-detail">' + esc(item.detail) + "</span>" : "") +
          (item.criteria ? '<span class="titem-crit"><span>기준</span>' + esc(item.criteria) + "</span>" : "") +
          (item.next ? '<span class="titem-next"><span>다음</span>' + esc(item.next) + "</span>" : "") +
          (panel
            ? '<span class="titem-cta"><span class="cta-lead">' + (done ? "✓ 완료" : "누르면 진행") + "</span>" +
              '<span class="cta-label">' + esc(ctaLabel) + "</span>" +
              '<span class="cta-arrow" aria-hidden="true">→</span></span>'
            : "") +
        "</button>" +
        panel +
      "</li>"
    );
  }

  function renderQItem(track, q, idx) {
    var id = q.id || "q" + idx;
    var entry = { key: track.id + ":" + id, id: id, kind: "question", data: q };
    var panel = renderActionPanel(entry);
    var done = isActionDone(entry.key);
    var ctaLabel = q.action_label || "답변 입력";

    return (
      '<li class="qitem' + (done ? " is-done" : "") + '" data-key="' + esc(entry.key) + '">' +
        '<button type="button" class="qitem-tap" data-act="toggle" data-key="' + esc(entry.key) + '"' +
          ' aria-expanded="false" aria-controls="' + esc(panelId(entry.key)) + '">' +
          '<span class="q-who">' + esc(whoLabel(q.who)) + "</span>" +
          '<span class="q-text">' + esc(q.text) + "</span>" +
          (q.due ? '<span class="q-due">' + esc(q.due) + "</span>" : "") +
          (panel
            ? '<span class="q-cta"><span class="cta-lead">' + (done ? "✓ 완료" : "누르면 진행") + "</span>" +
              '<span class="cta-label">' + esc(ctaLabel) + "</span>" +
              '<span class="cta-arrow" aria-hidden="true">→</span></span>'
            : "") +
        "</button>" +
        panel +
      "</li>"
    );
  }

  /* ---------- 카드 풍차(churn) 전용 섹션 ---------- */
  function ddayDiff(day) {
    if (!day) return null;
    var d = new Date(day + "T00:00:00+09:00");
    if (isNaN(d.getTime())) return null;
    return Math.round(dayNumber(kstParts(d)) - dayNumber(kstParts(new Date())));
  }

  function ddayLabel(day) {
    var diff = ddayDiff(day);
    if (diff === null) return "확인 필요";
    if (diff === 0) return "D-day";
    return diff > 0 ? "D-" + diff : "D+" + Math.abs(diff);
  }

  var WEEKDAYS_KO = ["일", "월", "화", "수", "목", "금", "토"];

  function dayWithWeekday(day) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || "");
    if (!m || ddayDiff(day) === null) return "날짜 확인 필요";
    return day + " (" + WEEKDAYS_KO[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] + ")";
  }

  function nextRoadItem(track) {
    var rm = track && track.churn && track.churn.roadmap;
    var items = (rm && rm.items) || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].state !== "done") return items[i];
    }
    return null;
  }

  function renderChurnRoadmap(c) {
    var items = (c.roadmap && c.roadmap.items) || [];
    if (!items.length) return "";
    var nx = null;
    for (var i = 0; i < items.length; i++) {
      if (items[i].state !== "done") { nx = items[i]; break; }
    }
    var hero;
    if (nx) {
      var diff = ddayDiff(nx.start);
      var cls = diff === null ? "" : diff < 0 ? " is-past" : diff <= 14 ? " is-urgent" : "";
      var label = ddayLabel(nx.start) + (diff !== null && diff < 0 ? " 늦음" : "");
      var sub = [];
      if (nx.target) sub.push("발급 목표 " + nx.target);
      if (nx.owner) sub.push(nx.owner);
      hero =
        '<div class="churn-hero">' +
          '<span class="churn-hero-kicker">🚀 다음 카드 준비</span>' +
          '<strong class="churn-hero-title">' + esc(nx.no) + "번 타자 · " + esc(nx.quarter) + "</strong>" +
          '<span class="churn-hero-date">' + esc(dayWithWeekday(nx.start)) + "</span>" +
          '<span class="churn-hero-dday' + cls + '">' + esc(label) + "</span>" +
          (sub.length ? '<p class="churn-hero-sub">' + esc(sub.join(" · ")) + "</p>" : "") +
        "</div>";
    } else {
      hero =
        '<div class="churn-hero">' +
          '<span class="churn-hero-kicker">🚀 다음 카드 준비</span>' +
          '<strong class="churn-hero-title">로드맵 전체 발급 완료</strong>' +
        "</div>";
    }
    var rows = items.map(function (it) {
      var state = it.state === "next" ? "next" : it.state === "done" ? "done" : "planned";
      var when = "준비 시작 " + dayWithWeekday(it.start) + (it.target ? " → 발급 목표 " + it.target : "");
      var badge = it.state === "done"
        ? '<span class="churn-dday" aria-label="발급 완료">✔</span>'
        : '<span class="churn-dday">' + esc(ddayLabel(it.start)) + "</span>";
      return (
        '<li class="churn-road-item ' + state + '">' +
          '<span class="churn-road-no">' + esc(it.no) + "</span>" +
          '<div class="churn-road-body">' +
            "<strong>" + esc(it.no) + "번 타자 · " + esc(it.quarter) + "</strong>" +
            '<span class="churn-road-when">' + esc(when) + "</span>" +
            (it.owner ? '<span class="churn-road-owner">명의 · ' + esc(it.owner) + "</span>" : "") +
            (it.expect ? '<span class="churn-road-expect">예상 · ' + esc(it.expect) + "</span>" : "") +
            (it.condition ? '<span class="churn-road-cond">조건 · ' + esc(it.condition) + "</span>" : "") +
          "</div>" + badge +
        "</li>"
      );
    }).join("");
    return hero + '<h3 class="dsec-title">🗺️ 분기별 로드맵</h3><ol class="churn-road">' + rows + "</ol>";
  }

  function renderChurnCooldowns(c) {
    var items = (c.cooldowns && c.cooldowns.items) || [];
    if (!items.length) return "";
    return (
      '<h3 class="dsec-title">⏳ 해지 · 쿨타임 시계</h3><ul class="churn-cools">' +
      items.map(function (it) {
        var hasDate = ddayDiff(it.cancel_from) !== null;
        var key = it.role === "핵심 회전축" ? " key" : "";
        return (
          "<li>" +
            '<div class="churn-cool-top"><strong>' + esc(it.name) + "</strong>" +
              (hasDate ? '<span class="churn-dday">' + esc(ddayLabel(it.cancel_from)) + "</span>" : "") +
            "</div>" +
            '<span class="churn-cool-when">' + esc(it.cancel_label || "확인 필요") + "</span>" +
            (it.reenter ? '<span class="churn-cool-reenter">' + esc(it.reenter) + "</span>" : "") +
            (it.role ? '<span class="churn-cool-role' + key + '">' + esc(it.role) + "</span>" : "") +
          "</li>"
        );
      }).join("") + "</ul>"
    );
  }

  function renderChurn(track) {
    var c = track.churn;
    if (!c) return "";
    var steps = c.timeline || [];
    var marks = { done: "✔", now: "▶", todo: "○" };
    var holds = c.holdings || [];
    var cur = c.current || {};
    var facts = [
      ["카드", cur.card], ["명의", cur.owner], ["신청 경로", cur.channel],
      ["실적 달성", cur.progress], ["실적 마감", cur.deadline],
      ["예상 실수령 캐시백", cur.cashback], ["누적 수익", cur.total],
      ["관리비 자동이체", cur.autopay]
    ];
    return (
      '<section class="dsec churn">' +
        renderChurnRoadmap(c) +
        '<h3 class="dsec-title">💳 이번 분기 카드</h3>' +
        '<dl class="churn-facts">' +
          facts.map(function (f) {
            return "<div><dt>" + esc(f[0]) + "</dt><dd>" + esc(f[1] || "확인 필요") + "</dd></div>";
          }).join("") +
        "</dl>" +
        '<h3 class="dsec-title">🗓️ 진행 타임라인</h3>' +
        '<ol class="churn-steps">' +
          steps.map(function (st) {
            var state = marks[st.state] ? st.state : "todo";
            var dd = st.dday ? '<span class="churn-dday">' + esc(ddayLabel(st.date)) + "</span>" : "";
            return (
              '<li class="churn-step ' + state + '">' +
                '<i aria-hidden="true">' + marks[state] + "</i>" +
                '<div><strong>' + esc(st.label) + "</strong>" +
                '<span>' + esc(st.date ? fmtDay(st.date) : (st.note || "날짜 확인 필요")) + "</span></div>" + dd +
              "</li>"
            );
          }).join("") +
        "</ol>" +
        (holds.length
          ? '<h3 class="dsec-title">📌 기존 카드 정리 현황</h3><ul class="churn-holds">' +
            holds.map(function (h) {
              return "<li><strong>" + esc(h.name) + "</strong><span>" + esc(h.state || "확인 필요") + "</span></li>";
            }).join("") + "</ul>"
          : "") +
        renderChurnCooldowns(c) +
      "</section>"
    );
  }

  /* ---------- 비대면 리셀(resell) 전용 섹션 ---------- */
  function renderResell(track) {
    var r = track.resell;
    if (!r) return "";
    var m = r.month || {};
    var t = r.totals || {};
    var stages = (r.pipeline && r.pipeline.stages) || [];
    var current = r.current || [];
    var recent = r.recent || [];
    var rules = r.rules || {};

    var cells = [
      { label: "이번 달 거래", value: esc(m.deals_done || 0) + "건", note: m.deals_target ? "목표 " + esc(m.deals_target) + "건 · " + esc(m.label || "") : esc(m.label || "") },
      { label: "누적 순수익", value: esc(fmtManwon(t.net_profit_manwon)), note: t.deals_done ? "정산 " + esc(t.deals_done) + "건" : "정산 전" },
      { label: "진행 중 물품", value: current.length ? esc(current.length) + "건" : "없음", note: current.length ? esc(current[0].stage) : "다음 스캔 " + esc((track.next_run && track.next_run.label) || "확인 필요") }
    ];

    var flow = stages
      .map(function (s) {
        var on = (s.count || 0) > 0 ? " is-active" : "";
        return (
          '<li class="resell-flow-item' + on + '">' +
            '<span class="resell-flow-label">' + esc(s.label) + "</span>" +
            '<strong class="resell-flow-count">' + esc(s.count || 0) + "</strong>" +
          "</li>"
        );
      })
      .join('<li class="resell-flow-arrow" aria-hidden="true">→</li>');

    var list = current.length
      ? '<ul class="resell-list">' +
        current
          .map(function (c) {
            return (
              '<li class="resell-item tone-' + esc(c.tone || "info") + '">' +
                '<div class="resell-item-top">' +
                  "<strong>" + esc(c.name || "이름 확인 필요") + "</strong>" +
                  '<span class="resell-stage">' + esc(c.stage || "단계 확인") + "</span>" +
                "</div>" +
                '<span class="resell-item-meta">구매 · ' + esc(c.bought || "확인 필요") + " / 판매 · " + esc(c.sell || "미정") + "</span>" +
                '<span class="resell-item-profit">예상 순수익 ' + esc(fmtManwon(c.expect_profit_manwon)) + "</span>" +
                (c.next ? '<span class="resell-item-next">다음 · ' + esc(c.next) + "</span>" : "") +
              "</li>"
            );
          })
          .join("") +
        "</ul>"
      : '<p class="dsec-empty">진행 중인 물품이 없습니다. 다음 스캔은 ' + esc((track.next_run && track.next_run.label) || "확인 필요") + "입니다.</p>";

    var recentBlock = recent.length
      ? '<h3 class="dsec-title">🧾 최근 정산</h3><ul class="resell-recent">' +
        recent
          .map(function (x) {
            var sign = Number(x.profit_manwon) > 0 ? "+" : "";
            return (
              "<li>" +
                "<strong>" + esc(x.name || "물품") + "</strong>" +
                "<span>" + esc(x.channel || "채널 미정") + (x.settled ? " · " + esc(x.settled) : "") + "</span>" +
                '<b class="resell-profit">' + sign + esc(fmtManwon(x.profit_manwon)) + "</b>" +
              "</li>"
            );
          })
          .join("") +
        "</ul>"
      : "";

    var ruleLine = [rules.min_profit, rules.cadence, rules.channel, rules.scope]
      .filter(function (v) { return !!v; })
      .map(function (v) { return esc(v); })
      .join(" · ");

    return (
      '<section class="dsec resell">' +
        '<div class="resell-hero">' +
          '<span class="resell-kicker">🏷️ 비대면 리셀 · 3초 요약</span>' +
          cells
            .map(function (c) {
              return (
                '<div class="resell-cell">' +
                  "<span>" + c.label + "</span>" +
                  "<strong>" + c.value + "</strong>" +
                  "<em>" + c.note + "</em>" +
                "</div>"
              );
            })
            .join("") +
        "</div>" +
        (stages.length ? '<h3 class="dsec-title">🔄 단계별 현황</h3><ol class="resell-flow">' + flow + "</ol>" : "") +
        '<h3 class="dsec-title">📦 진행 중 물품</h3>' + list +
        recentBlock +
        (ruleLine ? '<p class="resell-rules">' + ruleLine + "</p>" : "") +
      "</section>"
    );
  }

  function renderDetail(track) {
    var s = statsFor(track);
    var f = trackFacts(track);
    var st = statusMeta(track);
    var items = track.tracking_items || [];
    var qs = track.open_questions || [];
    var meter = "";
    if (track.meter) {
      var mPct = track.meter.max ? Math.round((track.meter.value / track.meter.max) * 100) : 0;
      meter =
        '<div class="detail-meter">' +
          "<span>" + esc(track.meter.label) + "</span>" +
          "<strong>" + esc(track.meter.value) + " / " + esc(track.meter.max) + " " + esc(track.meter.unit || "") + "</strong>" +
          '<div class="bar"><div class="bar-fill" style="width:' + Math.max(mPct, 2) + '%"></div></div>' +
        "</div>";
    }

    return (
      '<article class="detail" data-card="' + esc(track.id) + '" style="--accent:' + esc(track.accent || "#5b8cff") + '">' +
        '<header class="detail-head">' +
          '<button type="button" class="back-btn" data-back>← 전체 보기</button>' +
          '<div class="detail-title">' +
            '<span class="detail-ico" aria-hidden="true">' + esc(track.icon) + "</span>" +
            '<div class="detail-titles">' +
              '<h2 class="detail-name"><span class="card-no">' + esc(track.no) + "</span>" + esc(track.name) + "</h2>" +
              '<p class="detail-tag">' + esc(track.tagline || "") + "</p>" +
            "</div>" +
            '<span class="badge ' + st.cls + '">' + esc(st.label) + "</span>" +
          "</div>" +
          '<p class="detail-summary">' + esc(track.summary || "") + "</p>" +
          '<div class="dstats">' +
            '<div class="dstat"><span>체크</span><strong data-count-for="' + esc(track.id) + '">' + s.done + " / " + s.total + " · " + s.pct + '%</strong></div>' +
            '<div class="dstat"><span>추적 항목</span><strong>' + f.items + "</strong></div>" +
            '<div class="dstat"><span>미결</span><strong>' + f.open + "</strong></div>" +
            '<div class="dstat"><span>다음 실행</span><strong>' + esc(fmtWhen(track.next_run && track.next_run.at, track.next_run && track.next_run.label)) + "</strong></div>" +
          "</div>" +
          '<div class="detail-bar"><span style="width:' + (s.pct || 0) + '%" data-fill-for="' + esc(track.id) + '"></span></div>' +
          meter +
          renderRoleChips() +
        "</header>" +
        '<div class="detail-cols">' +
          '<div class="detail-main">' +
            renderChurn(track) +
            renderResell(track) +
            '<section class="dsec">' +
              '<h3 class="dsec-title">🎯 추적 중인 대상<span class="dsec-count">' + items.length + "</span></h3>" +
              (items.length ? '<p class="dsec-hint">카드를 누르면 실행·회신 문구 복사, 답변 입력, 완료 표시 패널이 열립니다.</p>' : "") +
              (items.length
                ? '<ul class="titems">' +
                  items.map(function (i) { return renderTItem(track, i); }).join("") +
                  "</ul>"
                : '<p class="dsec-empty">등록된 추적 항목이 없습니다.</p>') +
            "</section>" +
            '<section class="dsec">' +
              '<h3 class="dsec-title">⏳ 미결 확인 사항 <span class="dsec-count">' + qs.length + "</span></h3>" +
              (qs.length ? '<p class="dsec-hint">내 확인 항목은 답을 적어 복사하면 그대로 회신됩니다.</p>' : "") +
              (qs.length
                ? '<ul class="qlist">' +
                  qs
                    .map(function (q, idx) {
                      return renderQItem(track, q, idx);
                    })
                    .join("") +
                  "</ul>"
                : '<p class="dsec-empty">미결 항목이 없습니다.</p>') +
            "</section>" +
            '<section class="dsec">' +
              '<h3 class="dsec-title">✅ 진행 체크 <span class="dsec-count">' + s.done + "/" + s.total + "</span></h3>" +
              renderChecks(track) +
            "</section>" +
          "</div>" +
          '<aside class="detail-side">' +
            '<section class="dsec">' +
              '<h3 class="dsec-title">🕒 실행 기록</h3>' +
              '<div class="runs">' + renderRunBox("next", track.next_run) + renderRunBox("last", track.last_run) + "</div>" +
            "</section>" +
            '<section class="dsec">' +
              '<h3 class="dsec-title">🗓️ 스케줄</h3>' +
              '<ul class="sched">' +
                (track.schedule || [])
                  .map(function (row) {
                    return '<li><span class="when">' + esc(row.when) + '</span><span class="what">' + esc(row.what) + "</span></li>";
                  })
                  .join("") +
              "</ul>" +
            "</section>" +
            '<section class="dsec">' +
              '<h3 class="dsec-title">👥 담당 분담</h3>' +
              renderOwners(track) +
            "</section>" +
            renderCommands(track) +
            renderLinks(track) +
            (track.note ? '<p class="card-note">' + esc(track.note) + "</p>" : "") +
          "</aside>" +
        "</div>" +
      "</article>"
    );
  }

  function renderTracks() {
    if (!statusData) return;
    var ovHost = el("track-overview");
    var dtHost = el("track-detail");
    if (!ovHost || !dtHost) return;
    if (state.track === "all") {
      ovHost.hidden = false;
      ovHost.innerHTML = statusData.tracks.map(renderOverviewCard).join("");
      dtHost.hidden = true;
      dtHost.innerHTML = "";
    } else {
      var track = trackById(state.track);
      ovHost.hidden = true;
      ovHost.innerHTML = "";
      dtHost.hidden = false;
      dtHost.innerHTML = track ? renderDetail(track) : "";
    }
    el("empty").hidden = uiListLength() > 0;
  }

  function uiListLength() {
    if (!statusData) return 0;
    return state.track === "all" ? statusData.tracks.length : (trackById(state.track) ? 1 : 0);
  }

  function refreshCounts(trackId) {
    var track = trackById(trackId);
    if (!track) return;
    var s = statsFor(track);
    Array.prototype.forEach.call(document.querySelectorAll('[data-count-for="' + trackId + '"]'), function (node) {
      node.textContent = s.done + " / " + s.total + " · " + s.pct + "%";
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-fill-for="' + trackId + '"]'), function (node) {
      node.style.width = (s.pct || 0) + "%";
    });
  }

  function renderAlerts() {
    var host = el("alerts");
    if (!statusData) return;
    var alerts = (statusData.alerts || []).filter(function (a) {
      return state.track === "all" || a.track === state.track;
    });
    if (!alerts.length) {
      host.innerHTML = "";
      return;
    }
    var warnCount = alerts.filter(function (a) { return a.level === "warn"; }).length;
    var infoCount = alerts.length - warnCount;
    var summary = [];
    if (warnCount) summary.push("확인 필요 " + warnCount);
    if (infoCount) summary.push("참고 " + infoCount);

    if (alerts._open == null) alerts._open = window.innerWidth > 720;

    host.innerHTML =
      '<div class="alerts-head">' +
        '<span class="alerts-dot" aria-hidden="true">' + (warnCount ? "⚠️" : "ℹ️") + "</span>" +
        "<strong>" + esc(summary.join(" · ")) + "</strong>" +
        '<button type="button" class="alerts-toggle" data-alerts-toggle aria-expanded="' +
          (alerts._open ? "true" : "false") + '">' + (alerts._open ? "접기" : "펼쳐 보기") + "</button>" +
      "</div>" +
      '<div class="alerts-body"' + (alerts._open ? "" : " hidden") + ">" +
      alerts.map(function (a) {
        var track = trackById(a.track);
        var icon = a.level === "warn" ? "⚠️" : "ℹ️";
        var actKey = "";
        if (track && a.item && actionEntry(track, a.item)) actKey = track.id + ":" + a.item;
        return (
          '<div class="alert ' + esc(a.level || "info") + '">' +
            '<span class="alert-icon" aria-hidden="true">' + icon + "</span>" +
            '<div class="alert-body">' +
              '<p class="alert-title">' + esc(a.title) + "</p>" +
              '<p class="alert-text">' + esc(a.text) + "</p>" +
              (actKey
                ? '<button type="button" class="alert-act" data-act="jump" data-key="' + esc(actKey) + '">지금 처리 <span aria-hidden="true">→</span></button>'
                : "") +
              (track
                ? '<button type="button" class="alert-link" data-jump="' + esc(track.id) + '">' + esc(track.icon + " " + track.name) + " 트랙 열기 →</button>"
                : "") +
            "</div>" +
          "</div>"
        );
      }).join("") +
      "</div>";
  }

  function renderTrackView() {
    renderRoles();
    renderFilters();
    renderProgress();
    renderAlerts();
    renderTracks();
  }

  /* =========================================================
     ⑤ 위기대응 · 50B (crisis.json)
     ========================================================= */
  var CRISIS_TONE = {
    keep: { label: "유지", cls: "keep" },
    cut: { label: "줄임", cls: "cut" },
    watch: { label: "점검", cls: "watch" }
  };

  function toneOf(item) {
    return CRISIS_TONE[(item && item.tone) || "watch"] || CRISIS_TONE.watch;
  }

  function renderCrisisHero() {
    var host = el("crisis-hero");
    if (!host || !crisisData) return;
    var h = crisisData.hero || {};

    var cells = (h.cells || [])
      .map(function (c) {
        var tone = toneOf(c);
        return (
          '<div class="bigcell" data-tone="' + esc(tone.cls) + '">' +
            '<span class="bigcell-icon" aria-hidden="true">' + esc(c.icon || "") + "</span>" +
            '<span class="bigcell-label">' + esc(c.label) + "</span>" +
            '<strong class="bigcell-value">' + esc(c.value) + "</strong>" +
            '<span class="bigcell-note">' + esc(c.note) + "</span>" +
          "</div>"
        );
      })
      .join("");

    var chips = (h.kpis || [])
      .map(function (k) {
        return (
          '<div class="kpi-chip">' +
            '<span class="kpi-chip-k">' + esc(k.label) + "</span>" +
            '<strong class="kpi-chip-v">' + esc(k.value) + "</strong>" +
            '<span class="kpi-chip-n">' + esc(k.note) + "</span>" +
          "</div>"
        );
      })
      .join("");

    host.innerHTML =
      '<div class="crisis-hero-inner">' +
        '<span class="regime-badge big ' + esc(h.regime_level || "fear") + '">' +
          '<span class="regime-dot" aria-hidden="true"></span>' + esc(h.regime) +
        "</span>" +
        (h.regime_note ? '<p class="crisis-regime-note">' + esc(h.regime_note) + "</p>" : "") +
        '<div class="cell-grid">' + cells + "</div>" +
        '<blockquote class="crisis-doctrine">' +
          '<span class="doctrine-mark" aria-hidden="true">”</span>' +
          esc(h.doctrine) +
          '<span class="doctrine-note">' + esc(h.doctrine_note) + "</span>" +
        "</blockquote>" +
        '<div class="crisis-stagebar">' +
          '<span class="crisis-stagebar-label">' + esc(h.goal_label) + "</span>" +
          '<div class="bar"><div class="bar-fill" style="width:' + Math.max(1, Math.min(100, Number(h.stage_pct) || 0)) + '%"></div></div>' +
          '<span class="crisis-stagebar-pct">' + esc(h.goal_note || "") + "</span>" +
        "</div>" +
        '<div class="kpi-strip">' + chips + "</div>" +
      "</div>";
  }

  function renderCrisisPrinciples() {
    var host = el("crisis-principles");
    if (!host || !crisisData) return;
    var list = crisisData.principles || [];
    host.innerHTML =
      '<div class="crisis-head">' +
        "<h2>10년 철칙 4가지</h2>" +
        "<p>무서울 때 확인하는 네 문장입니다.</p>" +
      "</div>" +
      '<div class="principle-grid">' +
        list
          .map(function (p) {
            return (
              '<article class="principle">' +
                '<div class="principle-head">' +
                  '<span class="principle-no">' + esc(p.no) + "</span>" +
                  '<span class="principle-ico" aria-hidden="true">' + esc(p.icon || "") + "</span>" +
                "</div>" +
                '<h3 class="principle-title">' + esc(p.title) + "</h3>" +
                '<p class="principle-text">' + esc(p.text) + "</p>" +
              "</article>"
            );
          })
          .join("") +
      "</div>";
  }

  function renderCrisisLeverage() {
    var host = el("crisis-leverage");
    if (!host || !crisisData) return;
    var lev = crisisData.leverage_mix || {};
    var split = lev.split || [];
    var flow = lev.cashflow || {};
    var burden = flow.burden || {};

    var splitBar = split
      .map(function (s) {
        var tone = toneOf(s);
        return '<span class="bigsplit-seg ' + esc(tone.cls) + '" style="width:' + Math.max(0, Math.min(100, Number(s.pct) || 0)) + '%"></span>';
      })
      .join("");

    var splitLegend = split
      .map(function (s) {
        var tone = toneOf(s);
        return (
          '<div class="bigsplit-item" data-tone="' + esc(tone.cls) + '">' +
            '<div class="bigsplit-item-head">' +
              '<strong class="bigsplit-pct">' + esc(s.pct) + "%</strong>" +
              '<span class="bigsplit-label">' + esc(s.label) + "</span>" +
            "</div>" +
            '<span class="bigsplit-caption">' + esc(s.caption) + "</span>" +
            (s.note ? '<span class="bigsplit-note">' + esc(s.note) + "</span>" : "") +
          "</div>"
        );
      })
      .join("");

    var miniRows = (lev.items || [])
      .map(function (i) {
        var tone = toneOf(i);
        return (
          '<div class="minirow" data-tone="' + esc(tone.cls) + '">' +
            '<span class="minirow-label">' + esc(i.label) + "</span>" +
            '<span class="minirow-pct">' + esc(i.pct) + "%</span>" +
            '<span class="minirow-role">' + esc(i.role) + "</span>" +
          "</div>"
        );
      })
      .join("");

    var steps = (flow.flow || [])
      .map(function (f) {
        var tone = toneOf(f);
        return (
          '<div class="flow-step" data-tone="' + esc(tone.cls) + '">' +
            '<span class="flow-op" aria-hidden="true">' + esc(f.op || "→") + "</span>" +
            '<span class="flow-body">' +
              '<strong class="flow-label">' + esc(f.label) + "</strong>" +
              '<span class="flow-sub">' + esc(f.sub) + "</span>" +
            "</span>" +
          "</div>"
        );
      })
      .join("");

    var incomeChips = (flow.items || [])
      .map(function (i) {
        return '<span class="income-chip">' + esc(i.label) + " " + esc(i.pct) + "%</span>";
      })
      .join("");

    host.innerHTML =
      '<div class="crisis-head">' +
        "<h2>" + esc(lev.title || "내 빚 & 남는 돈") + "</h2>" +
        "<p>" + esc(lev.subtitle || "") + "</p>" +
      "</div>" +
      '<div class="crisis-duo">' +
        '<div class="crisis-card">' +
          '<h3 class="crisis-card-title">빚, 두 갈래로 보기</h3>' +
          '<div class="bigsplit" role="img" aria-label="비싼 빚 ' + esc(lev.cut_pct) + '%, 싼 빚 ' + esc(lev.keep_pct) + '%">' + splitBar + "</div>" +
          '<div class="bigsplit-legend">' + splitLegend + "</div>" +
          '<details class="mini-detail">' +
            "<summary>빚 6갈래 자세히 보기</summary>" +
            '<div class="minirows">' + miniRows + "</div>" +
          "</details>" +
          (lev.note ? '<p class="crisis-note">' + esc(lev.note) + "</p>" : "") +
        "</div>" +
        '<div class="crisis-card">' +
          '<h3 class="crisis-card-title">' + esc(flow.title || "남는 돈 흐름") + "</h3>" +
          '<p class="crisis-card-sub">' + esc(flow.subtitle || "") + "</p>" +
          '<div class="flow-steps">' + steps + "</div>" +
          (incomeChips ? '<div class="income-line"><span class="income-k">들어오는 돈 구성</span>' + incomeChips + "</div>" : "") +
          (burden.label
            ? '<div class="burden">' +
                '<div class="burden-head">' +
                  '<span>' + esc(burden.label) + "</span>" +
                  '<strong>' + esc(burden.pct) + "%</strong>" +
                "</div>" +
                '<div class="burden-bar"><span style="width:' + Math.min(100, Number(burden.pct) || 0) + '%"></span></div>' +
                '<p class="crisis-note">' + esc(burden.note) + "</p>" +
              "</div>"
            : "") +
        "</div>" +
      "</div>";
  }

  function renderCrisisRoadmap() {
    var host = el("crisis-roadmap");
    if (!host || !crisisData) return;
    var rm = crisisData.roadmap || {};
    var stages = rm.stages || [];
    host.innerHTML =
      '<div class="crisis-head">' +
        "<h2>" + esc(rm.title || "4단계") + "</h2>" +
        "<p>" + esc(rm.subtitle || "") + "</p>" +
      "</div>" +
      '<ol class="roadmap">' +
        stages
          .map(function (s) {
            var current = s.status === "진행 중";
            var checks =
              current && (s.checks || []).length
                ? '<ul class="stage-checks">' +
                  (s.checks || [])
                    .slice(0, 3)
                    .map(function (c) {
                      return (
                        '<li class="' + (c.done ? "done" : "todo") + '">' +
                          '<span class="stage-check-mark" aria-hidden="true">' + (c.done ? "✓" : "○") + "</span>" +
                          esc(c.label) +
                        "</li>"
                      );
                    })
                    .join("") +
                  "</ul>"
                : "";
            return (
              '<li class="stage-card' + (current ? " is-current" : "") + '">' +
                '<div class="stage-top">' +
                  '<span class="stage-no">' + esc(s.stage) + "단계</span>" +
                  '<span class="stage-status ' + (current ? "on" : "idle") + '">' + esc(s.status) + "</span>" +
                "</div>" +
                '<h3 class="stage-name">' + esc(s.name) + "</h3>" +
                '<p class="stage-period">' + esc(s.period) + "</p>" +
                '<p class="stage-line">' + esc(s.line || s.target) + "</p>" +
                '<div class="stage-progress">' +
                  '<div class="bar"><div class="bar-fill" style="width:' + Math.min(100, Number(s.progress) || 0) + '%"></div></div>' +
                  "<span>" + esc(s.progress) + "%</span>" +
                "</div>" +
                checks +
              "</li>"
            );
          })
          .join("") +
      "</ol>" +
      (rm.note ? '<p class="crisis-note strong">' + esc(rm.note) + "</p>" : "");
  }

  function renderCrisisLog() {
    var host = el("crisis-log");
    if (!host || !crisisData) return;
    var log = crisisData.market_log || {};
    var entries = log.entries || [];
    var fields = (log.daily_fields || [])
      .map(function (f) { return '<span class="log-field">' + esc(f) + "</span>"; })
      .join("");

    host.innerHTML =
      '<div class="crisis-head">' +
        "<h2>" + esc(log.title || "폭락 일기") + "</h2>" +
        "<p>" + esc(log.subtitle || "") + "</p>" +
      "</div>" +
      '<ol class="timeline">' +
        entries
          .map(function (e) {
            var kind = e.tag_kind || "neutral";
            return (
              '<li class="tl-item" data-kind="' + esc(kind) + '">' +
                '<div class="tl-rail" aria-hidden="true"><span class="tl-dot ' + esc(kind) + '"></span></div>' +
                '<article class="tl-card">' +
                  '<div class="tl-head">' +
                    '<time class="tl-date">' + esc(e.date) + "</time>" +
                    '<span class="tl-tag ' + esc(kind) + '">' + esc(e.tag) + "</span>" +
                  "</div>" +
                  '<h3 class="tl-title">' + esc(e.headline) + "</h3>" +
                  '<div class="tl-facts">' +
                    '<p><span class="tl-k">시장</span><span class="tl-v">' + esc(e.market) + "</span></p>" +
                    '<p><span class="tl-k">계좌</span><span class="tl-v">' + esc(e.account) + "</span></p>" +
                  "</div>" +
                  '<p class="tl-block judge"><b>그날 판단</b>' + esc(e.judgment) + "</p>" +
                  '<p class="tl-block act"><b>한 행동</b>' + esc(e.action) + "</p>" +
                  '<p class="tl-block memo">' + esc(e.memo) + "</p>" +
                "</article>" +
              "</li>"
            );
          })
          .join("") +
      "</ol>" +
      (fields ? '<div class="log-fields"><span class="log-fields-k">매일 남길 것</span>' + fields + "</div>" : "");
  }

  function renderCrisisActions() {
    var host = el("crisis-actions");
    if (!host || !crisisData) return;
    var actions = crisisData.quick_actions || [];
    host.innerHTML =
      '<div class="crisis-head">' +
        "<h2>바로 시킬 일</h2>" +
        "<p>누르면 차차차에게 보낼 문구가 복사됩니다. 채팅에 붙여 넣으면 바로 합니다.</p>" +
      "</div>" +
      '<div class="qa-grid">' +
        actions
          .map(function (a) {
            return (
              '<button type="button" class="qa-card" data-crisis-copy="' + esc(a.id) + '">' +
                '<span class="qa-ico" aria-hidden="true">' + esc(a.icon) + "</span>" +
                '<span class="qa-body">' +
                  '<span class="qa-label">' + esc(a.label) + "</span>" +
                  '<span class="qa-note">' + esc(a.note) + "</span>" +
                "</span>" +
                '<span class="qa-go" aria-hidden="true">문구 복사 ⧉</span>' +
              "</button>"
            );
          })
          .join("") +
      "</div>" +
      '<p class="crisis-footnote" id="crisis-footnote">' +
        esc((crisisData.meta || {}).record_rule || "") +
      "</p>";
  }

  function renderCrisis() {
    if (!crisisData) return;
    renderCrisisHero();
    renderCrisisPrinciples();
    renderCrisisLeverage();
    renderCrisisRoadmap();
    renderCrisisLog();
    renderCrisisActions();
    var fb = el("crisis-fallback");
    if (fb) fb.hidden = true;
  }

  function crisisActionById(id) {
    if (!crisisData) return null;
    var list = crisisData.quick_actions || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  /* =========================================================
     ② 스킬 단축키
     ========================================================= */
  function skillMatches(skill, query) {
    if (!query) return true;
    var blob = [
      skill.name,
      skill.tagline,
      skill.when,
      (skill.inputs || []).join(" "),
      (skill.steps || []).join(" "),
      skill.output,
      skill.note,
      skill.command,
      skill.doc
    ].join(" ").toLowerCase();
    return blob.indexOf(query.toLowerCase()) >= 0;
  }

  function renderSkillFilters() {
    if (!skillsData) return;
    var cats = skillsData.meta.categories || [];
    var counts = {};
    skillsData.skills.forEach(function (s) {
      counts[s.category] = (counts[s.category] || 0) + 1;
    });
    var chips = [{ id: "all", icon: "◎", label: "전체", count: skillsData.skills.length }].concat(
      cats.map(function (c) {
        return { id: c.id, icon: c.icon, label: c.label, count: counts[c.id] || 0 };
      })
    );
    el("skill-filters").innerHTML = chips
      .map(function (c) {
        var on = state.skillCat === c.id;
        return (
          '<button type="button" class="chip" data-skill-cat="' + esc(c.id) + '"' +
          ' aria-pressed="' + (on ? "true" : "false") + '">' +
          '<span aria-hidden="true">' + esc(c.icon) + "</span>" + esc(c.label) +
          (c.count ? '<span class="chip-count">' + c.count + "</span>" : "") +
          "</button>"
        );
      })
      .join("");
  }

  function renderSkills() {
    if (!skillsData) return;
    var host = el("skills");
    var q = state.skillQ.trim();
    var list = skillsData.skills.filter(function (s) {
      if (state.skillCat !== "all" && s.category !== state.skillCat) return false;
      return skillMatches(s, q);
    });

    host.innerHTML = list
      .map(function (s) {
        var accent = CAT_ACCENT[s.category] || "#5b8cff";
        var owner = s.owner || "main";
        var ownerLabel = OWNER_LABEL[owner] || owner;
        return (
          '<article class="skill" data-skill-card="' + esc(s.id) + '" style="--accent:' + esc(accent) + '">' +
            '<div class="skill-head">' +
              '<span class="skill-ico" aria-hidden="true">' + esc(s.icon) + "</span>" +
              '<div class="skill-titles">' +
                '<h3 class="skill-name">' + hl(s.name, q) + "</h3>" +
                '<p class="skill-tagline">' + hl(s.tagline, q) + "</p>" +
              "</div>" +
              '<span class="owner-pill ' + esc(owner) + '">' + esc(ownerLabel) + "</span>" +
            "</div>" +
            (s.when ? '<p class="skill-when"><span>언제</span>' + hl(s.when, q) + "</p>" : "") +
            (s.steps && s.steps.length
              ? '<ol class="skill-steps">' + s.steps.map(function (x) { return "<li>" + hl(x, q) + "</li>"; }).join("") + "</ol>"
              : "") +
            '<div class="skill-io">' +
              '<div class="skill-io-row"><span class="skill-io-k">참고</span>' +
                '<div class="skill-io-v">' +
                  (s.inputs || []).map(function (x) { return '<code class="path">' + hl(x, q) + "</code>"; }).join("") +
                "</div>" +
              "</div>" +
              (s.output
                ? '<div class="skill-io-row"><span class="skill-io-k">출력</span><div class="skill-io-v"><span class="skill-out">' + hl(s.output, q) + "</span></div></div>"
                : "") +
            "</div>" +
            (s.note ? '<p class="skill-note">⚠ ' + hl(s.note, q) + "</p>" : "") +
            '<div class="skill-actions">' +
              '<button type="button" class="cmd-btn" data-skill-copy="' + esc(s.id) + '">' +
                '<span class="cmd-ico" aria-hidden="true">▶</span>' +
                "<span>실행 명령 복사</span>" +
                '<span class="cmd-tail">복사 ⧉</span>' +
              "</button>" +
              (s.doc
                ? '<button type="button" class="btn-mini" data-skill-doc="' + esc(s.id) + '">규칙 문서 경로</button>'
                : "") +
            "</div>" +
            '<p class="cmd-preview" data-skill-preview="' + esc(s.id) + '">' + esc(s.command || "") + "</p>" +
          "</article>"
        );
      })
      .join("");

    el("skills-empty").hidden = list.length > 0;
    el("skills-fallback").hidden = true;
  }

  function setSkillCat(id) {
    state.skillCat = id;
    renderSkillFilters();
    renderSkills();
  }

  function setSkillQuery(q) {
    state.skillQ = q;
    el("skill-clear").hidden = !q;
    renderSkills();
  }

  /* =========================================================
     ③ 세컨드 브레인
     ========================================================= */
  function brainMatches(entry, query) {
    if (!query) return true;
    var blob = [entry.title, entry.summary, entry.path, entry.type, (entry.tags || []).join(" ")].join(" ").toLowerCase();
    return blob.indexOf(query.toLowerCase()) >= 0;
  }

  function renderBrainFilters() {
    if (!brainData) return;
    var cats = brainData.meta.categories || [];
    var counts = {};
    brainData.entries.forEach(function (e) {
      counts[e.category] = (counts[e.category] || 0) + 1;
    });
    var chips = [{ id: "all", icon: "◎", label: "전체", count: brainData.entries.length }].concat(
      cats.map(function (c) {
        return { id: c.id, icon: c.icon, label: c.label, count: counts[c.id] || 0 };
      })
    );
    el("brain-filters").innerHTML = chips
      .map(function (c) {
        var on = state.brainCat === c.id;
        return (
          '<button type="button" class="chip" data-brain-cat="' + esc(c.id) + '"' +
          ' aria-pressed="' + (on ? "true" : "false") + '">' +
          '<span aria-hidden="true">' + esc(c.icon) + "</span>" + esc(c.label) +
          (c.count ? '<span class="chip-count">' + c.count + "</span>" : "") +
          "</button>"
        );
      })
      .join("");
  }

  function renderBrain() {
    if (!brainData) return;
    var q = state.brainQ.trim();
    var list = brainData.entries
      .filter(function (e) {
        if (state.brainCat !== "all" && e.category !== state.brainCat) return false;
        return brainMatches(e, q);
      })
      .sort(function (a, b) {
        return String(b.updated || "").localeCompare(String(a.updated || ""));
      });

    el("brain-count").textContent = list.length + "개 항목";
    el("brain-intro").textContent = brainData.meta.intro || el("brain-intro").textContent;

    el("brain").innerHTML = list
      .map(function (e) {
        var accent = CAT_ACCENT[e.category] || "#5b8cff";
        var link = "";
        if (e.url) {
          link = '<a class="brain-link" href="' + esc(e.url) + '" target="_blank" rel="noopener noreferrer">열기 ↗</a>';
        } else if (e.private_link) {
          link = '<span class="brain-lock" title="주소는 비공개 인덱스에 있습니다">🔒 주소 비공개</span>';
        } else if (e.private) {
          link = '<span class="brain-lock" title="파일은 개인 PC·드라이브에만 있습니다">🔒 비공개 경로</span>';
        }
        return (
          '<article class="brain-item" data-brain-item="' + esc(e.id) + '" data-cat="' + esc(e.category) + '"' +
            ' style="--accent:' + esc(accent) + '" tabindex="0" role="button" aria-expanded="false">' +
            '<div class="brain-head">' +
              '<span class="brain-ico" aria-hidden="true">' + esc(e.icon || "📄") + "</span>" +
              '<div class="brain-titles">' +
                '<h3 class="brain-title">' + hl(e.title, q) + "</h3>" +
                '<p class="brain-path"><code>' + hl(e.path, q) + "</code></p>" +
              "</div>" +
              '<span class="type-badge">' + hl(e.type, q) + "</span>" +
            "</div>" +
            '<p class="brain-summary">' + hl(e.summary, q) + "</p>" +
            '<div class="brain-foot">' +
              '<span class="brain-tags">' +
                (e.tags || []).slice(0, 4).map(function (t) { return "<span>#" + hl(t, q) + "</span>"; }).join("") +
              "</span>" +
              '<span class="brain-meta">' +
                (link ? link + '<span class="dot">·</span>' : "") +
                '<span class="brain-updated">' + esc(fmtDay(e.updated)) + "</span>" +
                '<button type="button" class="btn-mini" data-copy-path="' + esc(e.id) + '">경로 복사</button>' +
              "</span>" +
            "</div>" +
          "</article>"
        );
      })
      .join("");

    el("brain-empty").hidden = list.length > 0;
    el("brain-fallback").hidden = true;
  }

  function setBrainCat(id) {
    state.brainCat = id;
    renderBrainFilters();
    renderBrain();
  }

  function setBrainQuery(q) {
    state.brainQ = q;
    el("brain-clear").hidden = !q;
    renderBrain();
  }

  function brainById(id) {
    if (!brainData) return null;
    for (var i = 0; i < brainData.entries.length; i++) {
      if (brainData.entries[i].id === id) return brainData.entries[i];
    }
    return null;
  }

  /* =========================================================
     액션 카드 동작
     ========================================================= */
  function setPanelState(btn, open) {
    if (!btn) return;
    var key = btn.getAttribute("data-key") || "";
    var panel = document.getElementById(panelId(key));
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (panel) panel.hidden = !open;
    var card = btn.closest(".titem, .qitem");
    if (card) card.classList.toggle("open", !!open);
  }

  function togglePanel(btn) {
    var open = btn.getAttribute("aria-expanded") !== "true";
    setPanelState(btn, open);
    if (open) {
      var key = btn.getAttribute("data-key") || "";
      var panel = document.getElementById(panelId(key));
      if (panel) {
        var rect = panel.getBoundingClientRect();
        if (rect.bottom > window.innerHeight - 8) {
          panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }
      var input = panel && panel.querySelector(".ap-input");
      if (input && !input.value && window.innerWidth > 720) input.focus();
    }
  }

  function jumpToAction(key) {
    var at = String(key).indexOf(":");
    if (at < 0) return;
    var trackId = key.slice(0, at);
    if (!trackById(trackId)) return;
    setView("tracks");
    if (state.track !== trackId) setTrack(trackId, { scroll: false });
    var btn = document.querySelector('[data-act="toggle"][data-key="' + key + '"]');
    if (!btn) return;
    setPanelState(btn, true);
    var card = btn.closest(".titem, .qitem");
    if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function toggleDone(key) {
    var entry = entryByKey(key);
    if (!entry) return;
    var on = !localActions[key];
    if (on) localActions[key] = true;
    else delete localActions[key];
    writeMap(ACT_KEY, localActions);

    var card = document.querySelector('.titem[data-key="' + key + '"], .qitem[data-key="' + key + '"]');
    if (card) card.classList.toggle("is-done", on);
    var ctaLead = document.querySelector('[data-key="' + key + '"] .cta-lead');
    if (ctaLead) ctaLead.textContent = on ? "✓ 완료" : "누르면 진행";
    var doneBtn = document.querySelector('[data-act="done"][data-key="' + key + '"]');
    if (doneBtn) {
      doneBtn.textContent = on ? "완료 취소" : "완료로 표시";
      doneBtn.classList.toggle("on", on);
    }
    toast(on ? "완료로 표시했습니다 (이 브라우저에만 저장)" : "완료 표시를 해제했습니다");
  }

  function handleAct(btn) {
    var act = btn.getAttribute("data-act");
    var key = btn.getAttribute("data-key") || "";
    if (act === "toggle") {
      togglePanel(btn);
      return;
    }
    if (act === "jump") {
      jumpToAction(key);
      return;
    }
    if (act === "done") {
      toggleDone(key);
      return;
    }
    var entry = entryByKey(key);
    if (!entry) return;
    if (act === "copy") {
      if (!entry.data.action_prompt) return;
      copyText(entry.data.action_prompt, (entry.data.action_label || "실행") + " 문구를 복사했습니다");
      return;
    }
    if (act === "answer") {
      var input = document.querySelector('[data-answer="' + key + '"]');
      var value = ((input && input.value) || localDrafts[key] || "").trim();
      if (!value) {
        toast("먼저 답변을 입력해 주세요");
        if (input) input.focus();
        return;
      }
      localDrafts[key] = value;
      writeMap(DRAFT_KEY, localDrafts);
      copyText(copyLabel(entry) + " 답변: " + value, "답변을 복사했습니다 — 채팅에 붙여 넣으면 됩니다");
    }
  }

  /* =========================================================
     이벤트
     ========================================================= */
  function bindDelegates() {
    document.addEventListener("click", function (event) {
      var target = event.target.closest(
        "[data-act],[data-view],[data-track],[data-role],[data-cmd],[data-jump],[data-alerts-toggle]," +
        "[data-open],[data-back]," +
        "[data-crisis-copy],[data-skill-copy],[data-skill-doc],[data-skill-cat],[data-brain-cat],[data-copy-path]," +
        "[data-brain-item],#reset-checks"
      );
      if (!target) return;

      if (target.hasAttribute("data-act")) {
        handleAct(target);
        return;
      }

      if (target.hasAttribute("data-view")) {
        setView(target.getAttribute("data-view"));
        return;
      }

      if (target.hasAttribute("data-alerts-toggle")) {
        var body = document.querySelector(".alerts-body");
        if (body) {
          var open = body.hidden;
          body.hidden = !open;
          target.setAttribute("aria-expanded", open ? "true" : "false");
          target.textContent = open ? "접기" : "펼쳐 보기";
        }
        return;
      }

      if (target.id === "reset-checks") {
        localChecks = {};
        localActions = {};
        localDrafts = {};
        writeStore();
        writeMap(ACT_KEY, localActions);
        writeMap(DRAFT_KEY, localDrafts);
        renderTrackView();
        toast("내 체크·완료 표시·입력 초안을 초기화했습니다");
        return;
      }
      if (target.hasAttribute("data-back")) {
        setTrack("all");
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (target.hasAttribute("data-open")) {
        setView("tracks");
        setTrack(target.getAttribute("data-open"));
        return;
      }
      if (target.hasAttribute("data-track")) {
        setTrack(target.getAttribute("data-track"));
        return;
      }
      if (target.hasAttribute("data-role")) {
        setRole(target.getAttribute("data-role"));
        return;
      }
      if (target.hasAttribute("data-jump")) {
        setView("tracks");
        setTrack(target.getAttribute("data-jump"));
        return;
      }
      if (target.hasAttribute("data-cmd")) {
        var parts = target.getAttribute("data-cmd").split(":");
        var track = trackById(parts[0]);
        if (!track) return;
        var kind = parts[1];
        var text = (track.commands || {})[kind];
        if (!text) return;
        copyText(text, (kind === "main" ? "실행 명령" : "작업 지시") + "을 복사했습니다");
        var preview = document.querySelector('[data-preview="' + track.id + '"]');
        if (preview) {
          preview.textContent = text;
          preview.classList.add("open");
        }
        return;
      }

      if (target.hasAttribute("data-crisis-copy")) {
        var ca = crisisActionById(target.getAttribute("data-crisis-copy"));
        if (!ca) return;
        copyText(ca.prompt, ca.label + " 문구를 복사했습니다 — 채팅에 붙여 넣으세요");
        return;
      }

      if (target.hasAttribute("data-skill-cat")) {
        setSkillCat(target.getAttribute("data-skill-cat"));
        return;
      }
      if (target.hasAttribute("data-skill-copy")) {
        var id = target.getAttribute("data-skill-copy");
        var skill = null;
        (skillsData.skills || []).forEach(function (s) { if (s.id === id) skill = s; });
        if (!skill) return;
        copyText(skill.command, "실행 명령을 복사했습니다 — 차차차에게 붙여 넣으세요");
        var box = document.querySelector('[data-skill-preview="' + id + '"]');
        if (box) box.classList.toggle("open", true);
        return;
      }
      if (target.hasAttribute("data-skill-doc")) {
        var sid = target.getAttribute("data-skill-doc");
        var sk = null;
        (skillsData.skills || []).forEach(function (s) { if (s.id === sid) sk = s; });
        if (sk && sk.doc) copyText(sk.doc, "규칙 문서 경로를 복사했습니다");
        return;
      }

      if (target.hasAttribute("data-brain-cat")) {
        setBrainCat(target.getAttribute("data-brain-cat"));
        return;
      }
      if (target.hasAttribute("data-copy-path")) {
        var entry = brainById(target.getAttribute("data-copy-path"));
        if (entry) copyText(entry.path, "경로를 복사했습니다");
        return;
      }
      if (target.hasAttribute("data-brain-item")) {
        var expanded = target.classList.toggle("open");
        target.setAttribute("aria-expanded", expanded ? "true" : "false");
        return;
      }
    });

    document.addEventListener("keydown", function (event) {
      if (event.target.closest && event.target.closest("[data-act]")) return;
      var card = event.target.closest && event.target.closest("[data-open]");
      if (card && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        setView("tracks");
        setTrack(card.getAttribute("data-open"));
        return;
      }
      var item = event.target.closest && event.target.closest("[data-brain-item]");
      if (item && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        var open = item.classList.toggle("open");
        item.setAttribute("aria-expanded", open ? "true" : "false");
        return;
      }
      if (!event.target.classList || !event.target.classList.contains("viewtab")) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      var tabs = Array.prototype.slice.call(document.querySelectorAll(".viewtab"));
      var idx = tabs.indexOf(event.target);
      if (idx < 0) return;
      var next = event.key === "ArrowRight" ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
      var name = tabs[next].getAttribute("data-view");
      setView(name);
      tabs[next].focus();
    });

    document.addEventListener("change", function (event) {
      var input = event.target;
      if (!input || !input.hasAttribute || !input.hasAttribute("data-check")) return;
      var key = input.getAttribute("data-check");
      localChecks[key] = !!input.checked;
      writeStore();
      var label = input.closest(".check");
      if (label) label.classList.toggle("done", !!input.checked);
      renderProgress();
      renderFilters();
      var trackId = key.split(":")[0];
      refreshCounts(trackId);
      renderProgress();
      renderPicker();
    });

    document.addEventListener("input", function (event) {
      var input = event.target;
      if (!input || !input.hasAttribute || !input.hasAttribute("data-answer")) return;
      var key = input.getAttribute("data-answer");
      var value = input.value || "";
      if (value) localDrafts[key] = value;
      else delete localDrafts[key];
      writeMap(DRAFT_KEY, localDrafts);
    });

    var skillSearch = el("skill-search");
    if (skillSearch) {
      skillSearch.addEventListener("input", function () {
        setSkillQuery(skillSearch.value || "");
      });
    }
    var brainSearch = el("brain-search");
    if (brainSearch) {
      brainSearch.addEventListener("input", function () {
        setBrainQuery(brainSearch.value || "");
      });
    }
    var skillClear = el("skill-clear");
    if (skillClear) {
      skillClear.addEventListener("click", function () {
        if (skillSearch) skillSearch.value = "";
        setSkillQuery("");
        if (skillSearch) skillSearch.focus();
      });
    }
    var brainClear = el("brain-clear");
    if (brainClear) {
      brainClear.addEventListener("click", function () {
        if (brainSearch) brainSearch.value = "";
        setBrainQuery("");
        if (brainSearch) brainSearch.focus();
      });
    }
  }

  /* =========================================================
     ⑥ 체험단 — 방문 순서 폴더 카드 + 구글 드라이브 업로드
     data/experiences.json · data/drive_config.json
     ========================================================= */
  var EXP_KEY = "execdash.v5.experiences";
  var EXP_CID_KEY = "execdash.v5.drive_client_id";
  var RES_LABEL = { confirmed: "확정", call30: "30분 전 연락", tbd: "미정" };
  var expData = null;
  var driveCfg = { client_id: "", scope: "https://www.googleapis.com/auth/drive" };
  var expLocal = readMap(EXP_KEY);
  var expUploads = {};
  var expDay = "all";
  var drive = { token: "", expires: 0, client: null, gisPromise: null };

  function expSave() {
    try { localStorage.setItem(EXP_KEY, JSON.stringify(expLocal)); } catch (e) { /* 무시 */ }
  }

  function expRec(id) {
    return expLocal[id] || (expLocal[id] = { visited: false, uploaded: false, posted: false, memo: "" });
  }

  function expItem(id) {
    var list = (expData && expData.items) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function expDday(iso) {
    if (!iso) return { text: "확인 필요", cls: "" };
    var d = new Date(iso + "T00:00:00+09:00");
    if (isNaN(d.getTime())) return { text: "확인 필요", cls: "" };
    var diff = Math.round(dayNumber(kstParts(d)) - dayNumber(kstParts(new Date())));
    var text = diff === 0 ? "D-day" : diff > 0 ? "D-" + diff : "D+" + Math.abs(diff);
    return { text: text, cls: diff < 0 ? "over" : diff <= 3 ? "soon" : "" };
  }

  function expMd(iso) {
    var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso || "");
    return m ? Number(m[1]) + "/" + Number(m[2]) : "—";
  }

  function folderUrl(id) {
    return "https://drive.google.com/drive/folders/" + encodeURIComponent(id);
  }

  function expMatch(it, f) {
    if (f === "all") return true;
    if (f === "pending") return it.bookingStatus === "pending";
    if (f === "weekend") return it.dayRule === "weekend_ok";
    if (f === "weekday") return it.dayRule === "weekday_only";
    return it.day === f;
  }

  function expPending() {
    return ((expData && expData.items) || []).filter(function (x) { return x.bookingStatus === "pending"; })
      .sort(function (a, b) { return (a.deadline || "9999").localeCompare(b.deadline || "9999"); });
  }

  /* 매장 공개 예약번호만 사용 (본인 번호 금지) */
  function expPhoneHtml(it) {
    if (!it.phone) return '<span class="exp-phone is-none">☎ 번호 확인 필요 · 캠페인 #' + esc(it.campaign) + " 안내 확인</span>";
    if (it.phone.indexOf("*") >= 0) return '<span class="exp-phone is-none">☎ ' + esc(it.phone) + " · 전체 번호는 비공개 대장</span>";
    var tel = it.phone.replace(/[^0-9]/g, "");
    return '<a class="exp-phone" href="tel:' + esc(tel) + '">☎ ' + esc(it.phone) + "</a>" +
      '<button type="button" class="exp-btn exp-btn-quiet exp-copyphone" data-exp-phone="' + esc(it.phone) + '">복사</button>';
  }

  function expLimitBadges(it) {
    return (it.limitBadges || []).map(function (t) {
      var cls = /불가|휴무|전용|필수|조기마감/.test(t) ? " is-limit" : " is-ok";
      return '<span class="exp-lim' + cls + '">' + esc(t) + "</span>";
    }).join("");
  }

  function renderExpPending() {
    var host = el("exp-pending");
    if (!host || !expData) return;
    var list = expPending();
    if (!list.length) { host.hidden = true; return; }
    host.hidden = false;
    host.innerHTML = '<h3 class="exp-pending-title">⏳ 예약 미확정 ' + list.length + '곳 <small>마감 임박순</small></h3><ol class="exp-pending-list">' +
      list.map(function (it) {
        var dd = expDday(it.deadline);
        return '<li class="exp-pending-item"><div class="exp-pending-head"><strong>' + esc(it.name) + "</strong>" +
          '<span class="exp-dday ' + dd.cls + '">' + esc(dd.text) + " · " + esc(expMd(it.deadline)) + "</span></div>" +
          '<p class="exp-sub">#' + esc(it.campaign) + (it.region ? " · " + esc(it.region) : "") + (it.bookingRule ? " · " + esc(it.bookingRule) : "") + "</p>" +
          '<div class="exp-tags">' + expLimitBadges(it) + "</div>" +
          '<div class="exp-pending-call">' + expPhoneHtml(it) + "</div></li>";
      }).join("") + "</ol>";
  }

  function renderExpFilters() {
    var host = el("exp-filters");
    if (!host || !expData) return;
    var items = expData.items;
    var cnt = function (id) { return items.filter(function (x) { return expMatch(x, id); }).length; };
    var chips = [
      { id: "all", label: "전체" },
      { id: "pending", label: "⏳ 예약 미확정" }
    ].concat(
      expData.days.filter(function (d) { return d.id !== "tbd"; }).map(function (d) { return { id: d.id, label: d.label }; }),
      [{ id: "weekend", label: "🗓️ 주말 가능" }, { id: "weekday", label: "💼 평일만 가능" }]
    ).map(function (c) { c.n = cnt(c.id); return c; });
    host.innerHTML = chips.map(function (c) {
      var on = expDay === c.id;
      return '<button type="button" class="chip" data-exp-day="' + esc(c.id) + '" aria-pressed="' + (on ? "true" : "false") + '">' +
        esc(c.label) + ' <span class="chip-count">' + c.n + "</span></button>";
    }).join("");
  }

  function expSummary() {
    var items = (expData && expData.items) || [];
    var n = function (k) { return items.filter(function (it) { return expRec(it.id)[k]; }).length; };
    el("exp-summary").innerHTML =
      "<span>방문 <strong>" + n("visited") + "/" + items.length + "</strong></span>" +
      "<span>사진 업로드 <strong>" + n("uploaded") + "/" + items.length + "</strong></span>" +
      "<span>후기 발행 <strong>" + n("posted") + "/" + items.length + "</strong></span>";
  }

  function expTags(it) {
    var out = (it.tags || []).map(function (t) {
      if (t === "필수 키워드" && it.keywords && it.keywords.length) return "필수 키워드 · " + it.keywords.join(" · ");
      return t;
    });
    return out.map(function (t) { return '<span class="exp-tag">' + esc(t) + "</span>"; }).join("");
  }

  function expLines(list) {
    return '<ul class="exp-lines">' + (list || []).map(function (x) {
      return "<li" + (x.hi ? ' class="is-hi"' : "") + ">" + esc(x.t) + "</li>";
    }).join("") + "</ul>";
  }

  /* 🎁 제공 · ⏰ 조건 · 📝 지시사항 3단 블록 */
  function expBlocks(it) {
    var phone = it.phone ? '<div class="exp-pending-call">' + expPhoneHtml(it) + "</div>"
      : '<div class="exp-pending-call">' + expPhoneHtml(it) + "</div>";
    return '<div class="exp-blocks">' +
      '<section class="exp-blk blk-give"><h4>🎁 제공</h4><p class="exp-give">' + esc(it.give || it.offer || "확인 필요") + "</p></section>" +
      '<section class="exp-blk blk-cond"><h4>⏰ 조건</h4>' + expLines(it.cond) + phone + "</section>" +
      '<section class="exp-blk blk-todo"><h4>📝 지시사항</h4>' + expLines(it.todo) + "</section>" +
      "</div>";
  }

  function renderExpNotice() {
    var n = el("exp-notice");
    if (!n || !expData || !expData.meta || !expData.meta.notice) return;
    n.textContent = "⚠️ " + expData.meta.notice;
    n.hidden = false;
  }

  function expCard(it, no) {
    var rec = expRec(it.id);
    var dd = expDday(it.deadline);
    var res = RES_LABEL[it.reservation] ? it.reservation : "tbd";
    var time = it.time ? it.time : "시간 미정";
    var done = rec.visited && rec.uploaded && rec.posted;
    return (
      '<article class="exp-card' + (done ? " is-done" : "") + '" data-exp="' + esc(it.id) + '">' +
        '<header class="exp-card-head">' +
          '<span class="exp-no" aria-label="방문 순서">' + no + "</span>" +
          '<div class="exp-title"><h3>' + esc(it.name) + "</h3>" +
            '<p class="exp-sub">#' + esc(it.campaign) + (it.offer ? " · " + esc(it.offer) : "") + "</p></div>" +
          '<span class="exp-dday ' + dd.cls + '" title="리뷰 마감 ' + esc(expMd(it.deadline)) + '">' + esc(dd.text) + "</span>" +
        "</header>" +
        '<div class="exp-meta">' +
          '<span class="exp-time' + (it.time ? "" : " is-tbd") + '">🕒 ' + esc(time) + (it.time_note ? " <small>" + esc(it.time_note) + "</small>" : "") + "</span>" +
          '<span class="exp-res res-' + res + '">' + esc(RES_LABEL[res]) + (it.reservation_note && res !== "call30" ? " · " + esc(it.reservation_note) : "") + "</span>" +
          '<span class="exp-due">리뷰 마감 ' + esc(expMd(it.deadline)) + "</span>" +
        "</div>" +
        expBlocks(it) +
        '<div class="exp-checks">' +
          [["visited", "방문 완료"], ["uploaded", "사진 업로드 완료"], ["posted", "후기 발행 완료"]].map(function (c) {
            return '<label class="exp-check"><input type="checkbox" data-exp-check="' + c[0] + '"' + (rec[c[0]] ? " checked" : "") + "><span>" + c[1] + "</span></label>";
          }).join("") +
        "</div>" +
        '<div class="exp-actions">' +
          '<label class="exp-btn exp-upload">📸 사진·영상 바로 올리기' +
            '<input type="file" multiple accept="image/*,video/*" data-exp-file hidden></label>' +
          '<a class="exp-btn exp-btn-quiet" href="' + folderUrl(it.folder_id) + '" target="_blank" rel="noopener noreferrer">📁 드라이브 폴더 열기</a>' +
        "</div>" +
        '<ul class="exp-uplist" data-exp-uplist aria-live="polite"></ul>' +
        '<div class="exp-note">' +
          '<input type="text" class="exp-input" data-exp-memo maxlength="140" placeholder="한 줄 소감 (예: 국물이 깔끔, 대기 없음)" value="' + esc(rec.memo || "") + '" aria-label="한 줄 소감">' +
          '<button type="button" class="exp-btn exp-btn-quiet" data-exp-copy>📋 피클 후기 요청 복사</button>' +
        "</div>" +
        '<p class="exp-folder">폴더 · ' + esc(it.folder_name) + "</p>" +
      "</article>"
    );
  }

  function renderExperiences() {
    var host = el("experiences");
    if (!host || !expData) return;
    renderExpNotice();
    renderExpPending();
    renderExpFilters();
    expSummary();
    var badges = expData.badges || [];
    var html = "";
    if (expDay === "pending" || expDay === "weekend" || expDay === "weekday") {
      var flat = expData.items.filter(function (x) { return expMatch(x, expDay); })
        .sort(function (a, b) { return (a.deadline || "9999").localeCompare(b.deadline || "9999"); });
      html += '<h3 class="exp-day">' + esc(expDay === "pending" ? "예약 미확정 · 마감순" : expDay === "weekend" ? "주말 가능 · 마감순" : "평일만 가능 · 마감순") + "</h3>";
      flat.forEach(function (it) { html += expCard(it, expData.items.indexOf(it) + 1); });
      host.innerHTML = html;
      Object.keys(expUploads).forEach(expPaintUploads);
      return;
    }
    expData.days.forEach(function (day) {
      if (expDay !== "all" && expDay !== day.id) return;
      var items = expData.items.filter(function (x) { return x.day === day.id; });
      if (!items.length) return;
      html += '<h3 class="exp-day">' + esc(day.short) + (day.place ? " · " + esc(day.place) : "") + "</h3>";
      items.forEach(function (it) {
        html += expCard(it, expData.items.indexOf(it) + 1);
        badges.forEach(function (b) {
          if (b.after === it.id && b.day === day.id) {
            html += '<div class="exp-badge"><span>' + esc(b.icon) + " " + esc(b.time) + " " + esc(b.label) + "</span><small>" + esc(b.note || "") + "</small></div>";
          }
        });
      });
    });
    host.innerHTML = html;
    Object.keys(expUploads).forEach(expPaintUploads);
  }

  /* ---------- 드라이브 업로드 ---------- */
  function expSetAuthState(msg) {
    var n = el("exp-auth-state");
    if (n) n.textContent = msg;
  }

  function expClientId() {
    var v = "";
    try { v = localStorage.getItem(EXP_CID_KEY) || ""; } catch (e) { /* 무시 */ }
    return (v || driveCfg.client_id || "").trim();
  }

  function expLoadGis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (drive.gisPromise) return drive.gisPromise;
    drive.gisPromise = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { drive.gisPromise = null; reject(new Error("GIS load failed")); };
      document.head.appendChild(s);
    });
    return drive.gisPromise;
  }

  // 토큰 확보: 유효하면 즉시, 아니면 로그인 팝업 (사용자 동작 안에서 호출할 것)
  function expEnsureToken() {
    if (drive.token && Date.now() < drive.expires - 30000) return Promise.resolve(drive.token);
    var cid = expClientId();
    if (!cid) return Promise.reject(new Error("noclient"));
    return expLoadGis().then(function () {
      return new Promise(function (resolve, reject) {
        drive.client = google.accounts.oauth2.initTokenClient({
          client_id: cid,
          scope: driveCfg.scope,
          callback: function (resp) {
            if (resp && resp.access_token) {
              drive.token = resp.access_token;
              drive.expires = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
              expSetAuthState("로그인됨 · 업로드 가능");
              resolve(drive.token);
            } else {
              reject(new Error((resp && resp.error) || "auth"));
            }
          },
          error_callback: function (err) { reject(new Error((err && err.type) || "auth")); }
        });
        drive.client.requestAccessToken({ prompt: drive.token ? "" : "consent" });
      });
    });
  }

  function expPaintUploads(id) {
    var card = document.querySelector('.exp-card[data-exp="' + id + '"]');
    var list = expUploads[id];
    if (!card || !list) return;
    card.querySelector("[data-exp-uplist]").innerHTML = list.map(function (u) {
      var tail = u.state === "done" ? "✅ 완료" : u.state === "error" ? "⚠️ " + esc(u.err || "실패") : u.pct + "%";
      return '<li class="exp-up ' + u.state + '"><span class="exp-up-name">' + esc(u.name) + "</span>" +
        '<span class="exp-up-bar"><i style="width:' + (u.state === "done" ? 100 : u.pct) + '%"></i></span><span class="exp-up-state">' + tail + "</span></li>";
    }).join("");
  }

  function expSendOne(file, folderId, token, onPct) {
    return new Promise(function (resolve, reject) {
      var meta = { name: file.name, parents: [folderId] };
      var fail = function (xhr) { reject(new Error(xhr.status === 401 ? "로그인 만료" : xhr.status === 404 ? "폴더 권한 없음" : "HTTP " + xhr.status)); };
      var track = function (xhr) {
        xhr.upload.onprogress = function (e) { if (e.lengthComputable) onPct(Math.round((e.loaded / e.total) * 100)); };
        xhr.onerror = function () { reject(new Error("네트워크 오류")); };
      };
      if (file.size <= 5 * 1024 * 1024) {
        var b = "execdash" + Date.now().toString(36);
        var body = new Blob([
          "--" + b + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) + "\r\n",
          "--" + b + "\r\nContent-Type: " + (file.type || "application/octet-stream") + "\r\n\r\n",
          file, "\r\n--" + b + "--"
        ]);
        var x = new XMLHttpRequest();
        x.open("POST", "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name");
        x.setRequestHeader("Authorization", "Bearer " + token);
        x.setRequestHeader("Content-Type", "multipart/related; boundary=" + b);
        track(x);
        x.onload = function () { x.status >= 200 && x.status < 300 ? resolve() : fail(x); };
        x.send(body);
        return;
      }
      // 5MB 초과(주로 영상): 재개형 업로드
      var init = new XMLHttpRequest();
      init.open("POST", "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name");
      init.setRequestHeader("Authorization", "Bearer " + token);
      init.setRequestHeader("Content-Type", "application/json; charset=UTF-8");
      init.setRequestHeader("X-Upload-Content-Type", file.type || "application/octet-stream");
      init.onerror = function () { reject(new Error("네트워크 오류")); };
      init.onload = function () {
        var loc = init.getResponseHeader("Location");
        if (init.status !== 200 || !loc) return fail(init);
        var put = new XMLHttpRequest();
        put.open("PUT", loc);
        track(put);
        put.onload = function () { put.status >= 200 && put.status < 300 ? resolve() : fail(put); };
        put.send(file);
      };
      init.send(JSON.stringify(meta));
    });
  }

  function expUploadFiles(id, fileList) {
    var it = expItem(id);
    var files = Array.prototype.slice.call(fileList || []);
    if (!it || !files.length) return;
    if (!expClientId()) {
      toast("OAuth 설정 전입니다. '📁 드라이브 폴더 열기'로 올려 주세요.");
      var panel = el("exp-auth");
      if (panel) { panel.hidden = false; el("exp-auth-toggle").setAttribute("aria-expanded", "true"); }
      return;
    }
    var list = expUploads[id] = (expUploads[id] || []).filter(function (u) { return u.state !== "done"; });
    var entries = files.map(function (f) { var u = { name: f.name, pct: 0, state: "wait" }; list.push(u); return u; });
    expPaintUploads(id);
    expEnsureToken().then(function (token) {
      return files.reduce(function (chain, f, i) {
        return chain.then(function () {
          var u = entries[i];
          u.state = "up";
          return expSendOne(f, it.folder_id, token, function (p) { u.pct = p; expPaintUploads(id); })
            .then(function () { u.state = "done"; }, function (err) { u.state = "error"; u.err = err.message; })
            .then(function () { expPaintUploads(id); });
        });
      }, Promise.resolve());
    }).then(function () {
      var ok = entries.filter(function (u) { return u.state === "done"; }).length;
      if (ok) {
        expRec(id).uploaded = true;
        expSave();
        expSummary();
        var cb = document.querySelector('.exp-card[data-exp="' + id + '"] [data-exp-check="uploaded"]');
        if (cb) cb.checked = true;
      }
      toast(ok + "/" + entries.length + "개 업로드 완료 · " + it.name);
    }, function (err) {
      entries.forEach(function (u) { u.state = "error"; u.err = "로그인 실패"; });
      expPaintUploads(id);
      toast("구글 로그인에 실패했습니다. 폴더 열기 버튼으로 올려 주세요.");
    });
  }

  function expRequestText(it) {
    var rec = expRec(it.id);
    return "[체험단 후기 요청] " + it.name + " · " + (rec.uploaded ? "폴더 업로드 완료" : "폴더 업로드 대기") +
      " (" + it.folder_name + ") · 소감: " + ((rec.memo || "").trim() || "없음");
  }

  function bindExperiences() {
    var view = el("view-experiences");
    if (!view) return;
    view.addEventListener("click", function (e) {
      var chip = e.target.closest("[data-exp-day]");
      if (chip) { expDay = chip.getAttribute("data-exp-day"); renderExperiences(); return; }
      var ph = e.target.closest("[data-exp-phone]");
      if (ph) { copyText(ph.getAttribute("data-exp-phone"), "예약 번호를 복사했습니다"); return; }
      var card = e.target.closest(".exp-card");
      if (e.target.closest("[data-exp-copy]") && card) {
        var it = expItem(card.getAttribute("data-exp"));
        if (it) copyText(expRequestText(it), "후기 요청 문구를 복사했습니다");
        return;
      }
      if (e.target.closest("#exp-auth-toggle")) {
        var p = el("exp-auth");
        p.hidden = !p.hidden;
        el("exp-auth-toggle").setAttribute("aria-expanded", p.hidden ? "false" : "true");
        el("exp-client-id").value = expClientId();
        return;
      }
      if (e.target.closest("#exp-client-save")) {
        var v = el("exp-client-id").value.trim();
        try { v ? localStorage.setItem(EXP_CID_KEY, v) : localStorage.removeItem(EXP_CID_KEY); } catch (er) { /* 무시 */ }
        expSetAuthState(expClientId() ? "클라이언트 ID 저장됨 · 로그인 필요" : "연동 전 · 직링크 모드");
        toast("저장했습니다");
        return;
      }
      if (e.target.closest("#exp-signin")) {
        expEnsureToken().then(function () { toast("로그인됨"); }, function (err) {
          toast(err.message === "noclient" ? "먼저 클라이언트 ID를 저장하세요" : "로그인에 실패했습니다");
        });
      }
    });
    view.addEventListener("change", function (e) {
      var card = e.target.closest(".exp-card");
      if (!card) return;
      var id = card.getAttribute("data-exp");
      var key = e.target.getAttribute("data-exp-check");
      if (key) {
        expRec(id)[key] = e.target.checked;
        expSave();
        expSummary();
        card.classList.toggle("is-done", !!(expRec(id).visited && expRec(id).uploaded && expRec(id).posted));
      } else if (e.target.hasAttribute("data-exp-file")) {
        expUploadFiles(id, e.target.files);
        e.target.value = "";
      }
    });
    view.addEventListener("input", function (e) {
      var card = e.target.closest(".exp-card");
      if (card && e.target.hasAttribute("data-exp-memo")) {
        expRec(card.getAttribute("data-exp")).memo = e.target.value;
        expSave();
      }
    });
  }

  /* ---------- 시작 ---------- */
  function fetchJson(path) {
    var bust = path + (path.indexOf("?") >= 0 ? "&" : "?") + "t=" + Date.now();
    return fetch(bust, { cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status + " " + path);
      return res.json();
    });
  }

  /* 🔄 새로고침: 해시 유지 + ?v=타임스탬프로 캐시 우회 강제 리로드 */
  function bindRefresh() {
    var btn = document.getElementById("refresh-btn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      btn.disabled = true;
      btn.classList.add("is-loading");
      location.replace(location.pathname + "?v=" + Date.now() + (location.hash || ""));
    });
  }

  function bindScrollCompact() {
    var bar = document.querySelector(".topbar");
    if (!bar) return;
    var onScroll = function () {
      bar.classList.toggle("compact", window.scrollY > 48);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  function parseHash() {
    var raw = (location.hash || "").replace(/^#/, "");
    var parts = raw.split("/");
    return {
      view: VIEWS.indexOf(parts[0]) >= 0 ? parts[0] : null,
      track: parts[1] || ""
    };
  }

  function initialView() {
    var hash = parseHash();
    if (hash.view) return hash.view;
    try {
      var saved = localStorage.getItem(VIEW_KEY);
      if (saved && VIEWS.indexOf(saved) >= 0) return saved;
    } catch (e) {
      /* 무시 */
    }
    return "tracks";
  }

  function initialTrack() {
    var hash = parseHash();
    if (hash.track && trackById(hash.track)) return hash.track;
    try {
      var saved = localStorage.getItem(TRACK_KEY);
      if (saved && (saved === "all" || trackById(saved))) return saved;
    } catch (e) {
      /* 무시 */
    }
    return "all";
  }

  function start() {
    Promise.all([
      fetchJson("data/status.json").catch(function (err) {
        if (window.console && console.error) console.error("[dashboard] status", err);
        el("fallback").hidden = false;
        el("overall-meta").textContent = "상태 파일을 읽지 못했습니다.";
        return null;
      }),
      fetchJson("data/crisis.json").catch(function (err) {
        if (window.console && console.error) console.error("[dashboard] crisis", err);
        el("crisis-fallback").hidden = false;
        return null;
      }),
      fetchJson("data/skills.json").catch(function (err) {
        if (window.console && console.error) console.error("[dashboard] skills", err);
        el("skills-fallback").hidden = false;
        return null;
      }),
      fetchJson("data/brain.json").catch(function (err) {
        if (window.console && console.error) console.error("[dashboard] brain", err);
        el("brain-fallback").hidden = false;
        return null;
      }),
      fetchJson("data/experiences.json").catch(function (err) {
        if (window.console && console.error) console.error("[dashboard] experiences", err);
        el("exp-fallback").hidden = false;
        return null;
      }),
      fetchJson("data/drive_config.json").catch(function () { return null; })
    ]).then(function (results) {
      statusData = results[0];
      crisisData = results[1];
      skillsData = results[2];
      brainData = results[3];
      expData = results[4] && Array.isArray(results[4].items) ? results[4] : null;
      if (results[5]) driveCfg = { client_id: results[5].client_id || "", scope: results[5].scope || driveCfg.scope };

      if (statusData && Array.isArray(statusData.tracks)) {
        statusData.tracks.forEach(function (t) { t.checklist = t.checklist || []; });
        renderHeader();
        renderTrackView();
      }
      if (crisisData) renderCrisis();
      if (skillsData && Array.isArray(skillsData.skills)) {
        el("skills-intro").textContent = (skillsData.meta || {}).intro || el("skills-intro").textContent;
        renderSkillFilters();
        renderSkills();
      }
      if (brainData && Array.isArray(brainData.entries)) {
        renderBrainFilters();
        renderBrain();
      }
      if (expData) {
        el("exp-intro").textContent = (expData.meta || {}).intro || el("exp-intro").textContent;
        renderExperiences();
      }
      bindExperiences();
      expSetAuthState(expClientId() ? "클라이언트 ID 저장됨 · 로그인 필요" : "연동 전 · 직링크 모드");
      renderTabCounts();
      var startView = initialView();
      var startTrack = statusData && Array.isArray(statusData.tracks) ? initialTrack() : "all";
      setView(startView, { scroll: false });
      if (statusData && Array.isArray(statusData.tracks)) setTrack(startTrack, { scroll: false });
      bindDelegates();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      start();
      bindRefresh();
      bindScrollCompact();
    });
  } else {
    start();
    bindRefresh();
    bindScrollCompact();
  }
})();
