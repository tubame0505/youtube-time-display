// ==UserScript==
// @name         X ホーム固定（フォロー中 + 最新）& 不要UI非表示
// @namespace    http://tampermonkey.net/
// @version      2.3
// @description  Xのホームを「フォロー中（最新順）」に固定し、「おすすめ」・プレミアム勧誘・本日のニュース・おすすめユーザー・トレンドを非表示にします
// @author       Your Name
// @match        https://x.com/*
// @match        https://twitter.com/*
// @icon         https://www.google.com/s2/favicons?domain=x.com
// @grant        none
// @run-at       document-start
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    // -------------------------------------------------------------------------
    // 1. 「最新」固定
    //    Following タイムラインは /HomeLatestTimeline に enableRanking を付けて
    //    リクエストされる。true = トップ（ランキング）、false = 最新（時系列）。
    //    @run-at document-start で X 本体より先に XHR と fetch をフックし、常に false にする。
    // -------------------------------------------------------------------------
    const HOME_LATEST_PATH = '/HomeLatestTimeline';
    const XTD_REQUEST_URL = Symbol('xtdRequestUrl');

    function forceChronological(variables) {
        if (!variables || typeof variables !== 'object') return false;
        if (typeof variables.enableRanking !== 'boolean') return false;
        if (variables.enableRanking === false) return false;
        variables.enableRanking = false;
        return true;
    }

    // variables は JSON 文字列として二重エンコードされている場合がある
    function parseVariables(raw) {
        try {
            let value = JSON.parse(raw);
            if (typeof value === 'string') value = JSON.parse(value);
            return value && typeof value === 'object' ? value : null;
        } catch (_) {
            return null;
        }
    }

    // URL の variables パラメータを書き換えた新しい URL 文字列を返す（変化なしは null）
    function rewriteUrlString(urlString) {
        if (typeof urlString !== 'string' || !urlString.includes(HOME_LATEST_PATH)) return null;
        try {
            const requestUrl = new URL(urlString, location.href);
            const rawVariables = requestUrl.searchParams.get('variables');
            if (!rawVariables) return null;
            const variables = parseVariables(rawVariables);
            if (!variables || !forceChronological(variables)) return null;
            requestUrl.searchParams.set('variables', JSON.stringify(variables));
            return requestUrl.toString();
        } catch (_) {
            return null;
        }
    }

    // JSON ボディの variables を書き換えた新しいボディ文字列を返す（変化なしは null）
    function rewriteJsonBody(body) {
        if (typeof body !== 'string') return null;
        try {
            const data = JSON.parse(body);
            if (!data || typeof data !== 'object') return null;
            let variables = data.variables;
            if (typeof variables === 'string') variables = parseVariables(variables);
            if (variables && typeof variables === 'object' && forceChronological(variables)) {
                return JSON.stringify(data);
            }
            if (forceChronological(data)) return JSON.stringify(data);
            return null;
        } catch (_) {
            return null;
        }
    }

    // URLSearchParams の variables を書き換えた新しい URLSearchParams を返す（変化なしは null）
    function rewriteUrlSearchParamsBody(params) {
        try {
            const rawVariables = params.get('variables');
            if (!rawVariables) return null;
            const variables = parseVariables(rawVariables);
            if (!variables || !forceChronological(variables)) return null;
            const next = new URLSearchParams(params);
            next.set('variables', JSON.stringify(variables));
            return next;
        } catch (_) {
            return null;
        }
    }

    const nativeOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        this[XTD_REQUEST_URL] = null;
        try {
            const urlString = typeof url === 'string' ? url : String(url);
            if (urlString.includes(HOME_LATEST_PATH)) {
                if (String(method).toUpperCase() === 'GET') {
                    const rewrittenUrl = rewriteUrlString(urlString);
                    if (rewrittenUrl) url = rewrittenUrl;
                } else {
                    // POST の variables は send() 側で書き換える
                    this[XTD_REQUEST_URL] = urlString;
                }
            }
        } catch (_) {
            // 解析できないリクエストはそのまま流す
        }
        return nativeOpen.call(this, method, url, ...rest);
    };

    const nativeSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
        if (this[XTD_REQUEST_URL]) {
            if (typeof body === 'string') {
                const rewritten = rewriteJsonBody(body);
                if (rewritten !== null) body = rewritten;
            } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
                const rewritten = rewriteUrlSearchParamsBody(body);
                if (rewritten) body = rewritten;
            }
        }
        return nativeSend.call(this, body);
    };

    // fetch でも HomeLatestTimeline を書き換える。
    // 新UI (2026-12〜) では GraphQL が fetch 経由になったため、XHR フックだけでは固定できない。
    if (typeof window !== 'undefined' && typeof window.fetch === 'function') {
        const nativeFetch = window.fetch.bind(window);
        window.fetch = function (input, init) {
            if (typeof input === 'string' || input instanceof URL) {
                const urlString = String(input);
                if (!urlString.includes(HOME_LATEST_PATH)) return nativeFetch(input, init);
                const rewrittenUrl = rewriteUrlString(urlString);
                let rewrittenBody = null;
                let hasRewrittenBody = false;
                if (init && typeof init.body === 'string') {
                    const rewritten = rewriteJsonBody(init.body);
                    if (rewritten !== null) {
                        rewrittenBody = rewritten;
                        hasRewrittenBody = true;
                    }
                } else if (init && typeof URLSearchParams !== 'undefined' && init.body instanceof URLSearchParams) {
                    const rewritten = rewriteUrlSearchParamsBody(init.body);
                    if (rewritten) {
                        rewrittenBody = rewritten;
                        hasRewrittenBody = true;
                    }
                }
                if (!rewrittenUrl && !hasRewrittenBody) return nativeFetch(input, init);
                const nextInit = hasRewrittenBody ? { ...init, body: rewrittenBody } : init;
                return nativeFetch(rewrittenUrl || input, nextInit);
            }

            if (typeof Request !== 'undefined' && input instanceof Request) {
                const rewrittenUrl = rewriteUrlString(input.url);

                // init.body が指定されている場合はそちらを優先して書き換える
                if (init && typeof init.body === 'string') {
                    const rewritten = rewriteJsonBody(init.body);
                    if (rewritten !== null || rewrittenUrl) {
                        return nativeFetch(
                            rewrittenUrl ? new Request(rewrittenUrl, input) : input,
                            { ...init, body: rewritten !== null ? rewritten : init.body }
                        );
                    }
                    return nativeFetch(input, init);
                }
                if (init && typeof URLSearchParams !== 'undefined' && init.body instanceof URLSearchParams) {
                    const rewritten = rewriteUrlSearchParamsBody(init.body);
                    if (rewritten || rewrittenUrl) {
                        return nativeFetch(
                            rewrittenUrl ? new Request(rewrittenUrl, input) : input,
                            { ...init, body: rewritten || init.body }
                        );
                    }
                    return nativeFetch(input, init);
                }

                const contentType = input.headers.get('content-type') || '';
                const isJsonBody = input.method !== 'GET' && input.method !== 'HEAD' &&
                    (contentType.includes('application/json') || contentType.includes('application/x-www-form-urlencoded'));
                if (!isJsonBody) {
                    return rewrittenUrl ? nativeFetch(new Request(rewrittenUrl, input), init) : nativeFetch(input, init);
                }

                // JSON / フォームボディは clone して読み、書き換えてから送信する
                return input.clone().text().then((text) => {
                    let rewrittenBody = null;
                    let hasRewrittenBody = false;
                    if (contentType.includes('application/json')) {
                        const rewritten = rewriteJsonBody(text);
                        if (rewritten !== null) {
                            rewrittenBody = rewritten;
                            hasRewrittenBody = true;
                        }
                    } else {
                        const rewritten = rewriteUrlSearchParamsBody(new URLSearchParams(text));
                        if (rewritten) {
                            rewrittenBody = rewritten.toString();
                            hasRewrittenBody = true;
                        }
                    }
                    if (!rewrittenUrl && !hasRewrittenBody) return nativeFetch(input, init);
                    if (!hasRewrittenBody) return nativeFetch(new Request(rewrittenUrl, input), init);
                    return nativeFetch(new Request(rewrittenUrl || input.url, {
                        method: input.method,
                        headers: input.headers,
                        body: rewrittenBody,
                        credentials: input.credentials,
                        mode: input.mode,
                        cache: input.cache,
                        redirect: input.redirect,
                        referrer: input.referrer,
                        signal: input.signal,
                        integrity: input.integrity
                    }), init);
                }).catch(() => nativeFetch(input, init));
            }

            return nativeFetch(input, init);
        };
    }

    // -------------------------------------------------------------------------
    // 2. 不要UIの非表示
    //    CSS で行うため、DOM の変化ごとに要素を探す必要がない。
    // -------------------------------------------------------------------------
    const STYLE_ID = 'xtd-style';
    const CSS = `
/* ホーム: 「おすすめ」タブを隠す（旧UI: primaryColumn / 新UI: main） */
html.xtd-home :is([data-testid="primaryColumn"], main) [role="tablist"] > [role="presentation"]:first-child,
html.xtd-home :is([data-testid="primaryColumn"], main) [role="tablist"] > [role="tab"]:first-child {
    display: none !important;
}

html.xtd-home :is([data-testid="primaryColumn"], main) [role="tablist"] > div:first-child:has([role="tab"]) {
    display: none !important;
}

/* 左ナビ: プレミアム */
[data-testid="premium-signup-tab"],
a[href*="/i/premium_sign_up"] {
    display: none !important;
}

/* サイドバー: プレミアム勧誘 / 本日のニュース（本体） */
[aria-label="プレミアムにサブスクライブ"],
[aria-label="Subscribe to Premium"],
div[aria-label*="プレミアムにサブスクライブ"],
div[aria-label*="Subscribe to Premium"],
[data-testid="news_sidebar"] {
    display: none !important;
}

/* サイドバー: おすすめユーザー */
[aria-label="おすすめユーザー"],
[aria-label="Who to follow"] {
    display: none !important;
}

[data-testid="sidebarColumn"] div:has(> aside[aria-label="おすすめユーザー"]):not(:has([data-testid="SearchBox_Search_Input"])),
[data-testid="sidebarColumn"] div:has(> aside[aria-label="Who to follow"]):not(:has([data-testid="SearchBox_Search_Input"])) {
    display: none !important;
}

/* サイドバー: いまを見つけよう（トレンド） */
[aria-label="タイムライン: 速報"],
[aria-label="Timeline: Trending now"] {
    display: none !important;
}

[data-testid="sidebarColumn"] section:has([aria-label="タイムライン: 速報"]):not(:has([data-testid="SearchBox_Search_Input"])),
[data-testid="sidebarColumn"] section:has([aria-label="Timeline: Trending now"]):not(:has([data-testid="SearchBox_Search_Input"])) {
    display: none !important;
}

/* サイドバー: カード枠ごと消す（:has 非対応環境では上のルールのみ有効） */
[data-testid="sidebarColumn"] div:has(> aside[aria-label="プレミアムにサブスクライブ"]):not(:has([data-testid="SearchBox_Search_Input"])),
[data-testid="sidebarColumn"] div:has(> aside[aria-label="Subscribe to Premium"]):not(:has([data-testid="SearchBox_Search_Input"])),
[data-testid="sidebarColumn"] div:has(> [data-testid="news_sidebar"]):not(:has([data-testid="SearchBox_Search_Input"])) {
    display: none !important;
}

/* 新UI (2026-12〜): 右サイドバーは <aside> 内の <section> カード */
:is([data-app-frame] aside, main + aside) section:has([data-who-to-follow]) {
    display: none !important;
}

:is([data-app-frame] aside, main + aside) section:has(a[href^="/i/trending/"]):not(:has([data-href*="src=trend_click"])):not(:has(> a[href="/explore"])) {
    display: none !important;
}

:is([data-app-frame] aside, main + aside) section:has(> a[href="/explore"]) {
    display: none !important;
}

:is([data-app-frame] aside, main + aside) section:has(> div > section [data-href*="src=trend_click"]) {
    display: none !important;
}

/* JS フォールバックで見出しから特定したカード */
[data-xtd-hidden] {
    display: none !important;
}

/* タイムライン内のプレミアム勧誘カード */
[data-testid="super-upsell-UpsellCardRenderProperties"],
[data-testid="super-upsell-UpsellButtonRenderProperties"] {
    display: none !important;
}

[data-testid="cellInnerDiv"]:has([data-testid="super-upsell-UpsellCardRenderProperties"]) {
    display: none !important;
}
`;

    function injectStyles() {
        if (!document.documentElement || document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = CSS;
        (document.head || document.documentElement).appendChild(style);
    }

    // -------------------------------------------------------------------------
    // 2.5 サイドバーの不要モジュール（新UI 2026-12〜 対応）
    //      新UI の右サイドバーは [data-app-frame] 内の <aside>、カードは <section>。
    //      既知の構造は CSS で即時非表示にし、見出しテキストからのフォールバックも行う。
    // -------------------------------------------------------------------------
    const SIDEBAR_ROOT_SELECTOR = '[data-testid="sidebarColumn"], [data-app-frame] aside, main + aside';
    const SIDEBAR_HEADING_SELECTOR = 'h2, h3, [role="heading"]';
    const SIDEBAR_SEARCH_SELECTOR = '[data-testid="SearchBox_Search_Input"], input[type="search"], [role="search"]';
    const SIDEBAR_HIDDEN_ATTR = 'data-xtd-hidden';
    const SIDEBAR_HIDE_PATTERNS = [
        /^(本日のニュース|今日のニュース|Today[’']s News)$/i,
        /^(「?いま」?を?(?:見|み)?つけよう|いまどうしてる[？?]?|What[’']s happening|Trending now)$/i,
        /^(おすすめユーザー|Who to follow)$/i,
        /^(プレミアム(にサブスクライブ(する)?)?|Subscribe to Premium)$/i
    ];
    const SIDEBAR_SCAN_DELAY_MS = 100;

    let sidebarObserver = null;
    let sidebarRoots = [];
    let sidebarScanTimer = null;

    function getSidebarRoots() {
        const roots = [];
        for (const root of document.querySelectorAll(SIDEBAR_ROOT_SELECTOR)) {
            if (root.closest('[role="dialog"], [role="menu"], [data-base-ui-portal]')) continue;
            if (roots.some((existing) => existing.contains(root))) continue;
            roots.push(root);
        }
        return roots;
    }

    function hideSidebarCard(card, root) {
        if (!card || card === root || !root.contains(card)) return;
        if (card.querySelector(SIDEBAR_SEARCH_SELECTOR)) return;
        if (card.getAttribute(SIDEBAR_HIDDEN_ATTR) === '') return;
        card.setAttribute(SIDEBAR_HIDDEN_ATTR, '');
    }

    function findHeadingCard(heading, root) {
        let card = heading.closest('section');
        if (card && card !== root && root.contains(card)) return card;

        card = heading.closest('aside');
        if (card && card !== root && root.contains(card)) return card;

        card = heading;
        while (card.parentElement && card.parentElement !== root) {
            const parent = card.parentElement;
            if (parent.children.length !== 1) break;
            if (parent.querySelector(SIDEBAR_SEARCH_SELECTOR)) break;
            card = parent;
        }
        return card === heading ? null : card;
    }

    function findPremiumCard(anchor, root) {
        let card = anchor.closest('section');
        if (!card || card === root || !root.contains(card)) {
            card = anchor.parentElement;
            if (!card || card === root) return null;
            while (card.parentElement && card.parentElement !== root && card.parentElement.children.length === 1) {
                card = card.parentElement;
            }
        }
        if (!card || card === root || !root.contains(card)) return null;
        if (card.textContent.replace(/\s+/g, '').length > 400) return null;
        return card;
    }

    function hideSidebarModules() {
        for (const root of getSidebarRoots()) {
            for (const heading of root.querySelectorAll(SIDEBAR_HEADING_SELECTOR)) {
                const text = (heading.textContent || '').replace(/\s+/g, ' ').trim();
                if (text.length > 40) continue;
                if (!SIDEBAR_HIDE_PATTERNS.some((pattern) => pattern.test(text))) continue;
                hideSidebarCard(findHeadingCard(heading, root), root);
            }
            for (const anchor of root.querySelectorAll('a[href^="/i/premium_sign_up"]')) {
                hideSidebarCard(findPremiumCard(anchor, root), root);
            }
        }
    }

    function scheduleSidebarScan() {
        if (sidebarScanTimer !== null) return;
        sidebarScanTimer = setTimeout(() => {
            sidebarScanTimer = null;
            hideSidebarModules();
        }, SIDEBAR_SCAN_DELAY_MS);
    }

    function refreshSidebarObserver() {
        const roots = getSidebarRoots();
        if (roots.length === sidebarRoots.length && roots.every((root, index) => root === sidebarRoots[index])) {
            return;
        }
        if (sidebarObserver) sidebarObserver.disconnect();
        sidebarRoots = roots;
        if (!roots.length) return;
        if (!sidebarObserver) {
            sidebarObserver = new MutationObserver(scheduleSidebarScan);
        }
        for (const root of roots) {
            sidebarObserver.observe(root, {
                childList: true,
                subtree: true,
                characterData: true
            });
        }
    }

    // -------------------------------------------------------------------------
    // 3. 「フォロー中」固定
    //    /home のときだけ MutationObserver を有効化し、100ms でスロットルする。
    //    aria-selected の変化も監視するため、X が「おすすめ」へ戻しても即座に戻す。
    // -------------------------------------------------------------------------
    const FOLLOWING_PATTERN = /following|フォロー中/i;
    const HOME_PATH = '/home';
    const CHECK_INTERVAL_MS = 100;
    const CLICK_COOLDOWN_MS = 800;

    let observer = null;
    let checkTimer = null;
    let scheduled = false;
    let lastRun = -CHECK_INTERVAL_MS;
    // performance.now() はページ開始直後は 0 付近のため、初回を抑止しないよう負値にする
    let lastClick = -CLICK_COOLDOWN_MS;
    let clickPending = false;
    let lastPath = '';

    function findFollowingTab() {
        const scope = document.querySelector('[data-testid="primaryColumn"]') ||
            document.querySelector('main') ||
            document;

        const structural = scope.querySelector(
            'nav [role="tablist"] > div:nth-child(2) > [role="tab"]'
        );
        if (structural && (
            FOLLOWING_PATTERN.test(structural.textContent || '') ||
            structural.getAttribute('aria-haspopup') === 'menu'
        )) {
            return structural;
        }

        for (const tab of scope.querySelectorAll('[role="tab"]')) {
            if (FOLLOWING_PATTERN.test(tab.textContent || '')) return tab;
        }
        return null;
    }

    function isTabSelected(tab) {
        if (tab.getAttribute('aria-selected') === 'true') return true;
        const dataSelected = tab.getAttribute('data-selected');
        return dataSelected !== null && dataSelected !== 'false';
    }

    function enforceFollowing() {
        if (location.pathname !== HOME_PATH) return;

        const tab = findFollowingTab();
        if (!tab) return;

        if (isTabSelected(tab)) {
            // クリックが反映された。以降は外部から「おすすめ」へ戻されても即座に戻せる。
            clickPending = false;
            return;
        }

        const now = performance.now();
        if (clickPending && now - lastClick < CLICK_COOLDOWN_MS) return;

        clickPending = true;
        lastClick = now;
        tab.click();
    }

    function scheduleCheck() {
        if (!observer) return;

        const now = performance.now();
        const wait = CHECK_INTERVAL_MS - (now - lastRun);
        if (wait <= 0) {
            lastRun = now;
            enforceFollowing();
            return;
        }
        if (scheduled) return;

        scheduled = true;
        checkTimer = setTimeout(() => {
            scheduled = false;
            checkTimer = null;
            if (!observer) return;
            lastRun = performance.now();
            enforceFollowing();
        }, wait);
    }

    function onMutations(records) {
        // 「おすすめ」へ切り替わった瞬間は待たずに戻す
        if (records.some((record) => record.type === 'attributes')) {
            lastRun = performance.now();
            enforceFollowing();
            return;
        }
        scheduleCheck();
    }

    function startObserver() {
        if (observer || !document.documentElement) return;
        observer = new MutationObserver(onMutations);
        observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['aria-selected', 'data-selected']
        });
    }

    function stopObserver() {
        if (observer) {
            observer.disconnect();
            observer = null;
        }
        if (checkTimer !== null) {
            clearTimeout(checkTimer);
            checkTimer = null;
        }
        scheduled = false;
    }

    function setHomeClass(isHome) {
        if (document.documentElement) {
            document.documentElement.classList.toggle('xtd-home', isHome);
        }
    }

    // -------------------------------------------------------------------------
    // 4. SPA ナビゲーション検出
    // -------------------------------------------------------------------------
    function onNavigate() {
        const path = location.pathname;
        if (path !== lastPath) {
            lastPath = path;
            lastRun = -CHECK_INTERVAL_MS;
            lastClick = -CLICK_COOLDOWN_MS;
            clickPending = false;
        }

        const isHome = path === HOME_PATH;
        setHomeClass(isHome);
        injectStyles();
        refreshSidebarObserver();
        hideSidebarModules();

        if (isHome) {
            startObserver();
            scheduleCheck();
        } else {
            stopObserver();
        }
    }

    for (const method of ['pushState', 'replaceState']) {
        const original = history[method];
        history[method] = function (...args) {
            const result = original.apply(this, args);
            onNavigate();
            return result;
        };
    }
    addEventListener('popstate', onNavigate);

    // 遷移検出の取りこぼし対策。パス比較だけなので軽量。
    setInterval(onNavigate, 1000);

    document.addEventListener('DOMContentLoaded', onNavigate, { once: true });
    onNavigate();
})();
