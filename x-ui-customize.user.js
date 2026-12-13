// ==UserScript==
// @name         X (Twitter) 自動で「フォロー中」に切り替え
// @namespace    http://tampermonkey.net/
// @version      1.1
// @description  Xのタイムラインが「おすすめ」になっていたら自動で「フォロー中」を選択します
// @author       Your Name
// @match        https://x.com/*
// @match        https://twitter.com/*
// @icon         https://www.google.com/s2/favicons?bb=x.com
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    // 切り替え処理を実行する関数
    const switchToFollowing = () => {
        // ホーム画面 (/home) にいる時だけ実行
        if (window.location.pathname !== '/home') return;

        // タブ（role="tab"）をすべて取得
        const tabs = document.querySelectorAll('[role="tab"]');

        tabs.forEach(tab => {
            const text = tab.innerText;
            const isSelected = tab.getAttribute('aria-selected') === 'true';

            // テキストが「フォロー中」または「Following」で、かつ選択されていない場合
            if ((text === 'フォロー中' || text === 'Following') && !isSelected) {
                tab.click();
                console.log('X-Following-Switcher: 「フォロー中」に切り替えました');
            }
        });
    };

    // ページの動的な変化を監視（SPA対策）
    const observer = new MutationObserver(() => {
        switchToFollowing();
    });

    // 監視の開始
    observer.observe(document.body, {
        childList: true,
        subtree: true
    });

    // 初回実行
    switchToFollowing();
})();
