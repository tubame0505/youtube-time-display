// ==UserScript==
// @name         X ホーム固定（フォロー中 + 最新）& 不要UI非表示
// @namespace    http://tampermonkey.net/
// @version      2.1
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
    //    @run-at document-start で X 本体より先に XHR をフックし、常に false にする。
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

    const nativeOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        this[XTD_REQUEST_URL] = null;
        try {
            const urlString = typeof url === 'string' ? url : String(url);
            if (urlString.includes(HOME_LATEST_PATH)) {
                if (String(method).toUpperCase() === 'GET') {
                    const requestUrl = new URL(urlString, location.href);
                    const rawVariables = requestUrl.searchParams.get('variables');
                    if (rawVariables) {
                        const variables = JSON.parse(rawVariables);
                        if (forceChronological(variables)) {
                            requestUrl.searchParams.set('variables', JSON.stringify(variables));
                            url = requestUrl.toString();
                        }
                    }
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
        if (this[XTD_REQUEST_URL] && typeof body === 'string') {
            try {
                const data = JSON.parse(body);
                if (data && forceChronological(data.variables)) {
                    body = JSON.stringify(data);
                }
            } catch (_) {
                // JSON 以外のボディはそのまま流す
            }
        }
        return nativeSend.call(this, body);
    };

    // -------------------------------------------------------------------------
    // 2. 不要UIの非表示
    //    CSS で行うため、DOM の変化ごとに要素を探す必要がない。
    // -------------------------------------------------------------------------
    const STYLE_ID = 'xtd-style';
    const CSS = `
/* ホーム: 「おすすめ」タブを隠す */
html.xtd-home [data-testid="primaryColumn"] [role="tablist"] > [role="presentation"]:first-child,
html.xtd-home [data-testid="primaryColumn"] [role="tablist"] > [role="tab"]:first-child {
    display: none !important;
}

html.xtd-home [data-testid="primaryColumn"] [role="tablist"] > div:first-child:has([role="tab"]) {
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
        const scope = document.querySelector('[data-testid="primaryColumn"]') || document;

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

    function enforceFollowing() {
        if (location.pathname !== HOME_PATH) return;

        const tab = findFollowingTab();
        if (!tab) return;

        if (tab.getAttribute('aria-selected') === 'true') {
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
            attributeFilter: ['aria-selected']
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
