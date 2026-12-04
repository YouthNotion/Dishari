"use strict";
(() => {
    "use strict";
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const toggle = document.querySelector("[data-nav-toggle]");
    const nav = document.querySelector("[data-nav]");
    if (toggle && nav) {
        const setOpen = (open) => {
            toggle.setAttribute("aria-expanded", String(open));
            nav.classList.toggle("is-open", open);
        };
        toggle.addEventListener("click", () => setOpen(toggle.getAttribute("aria-expanded") !== "true"));
        nav.addEventListener("click", (event) => {
            if (event.target instanceof Element && event.target.closest("a"))
                setOpen(false);
        });
        document.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && nav.classList.contains("is-open")) {
                setOpen(false);
                toggle.focus();
            }
        });
    }
    const header = document.querySelector("[data-header]");
    if (header) {
        const updateShadow = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
        updateShadow();
        window.addEventListener("scroll", updateShadow, { passive: true });
    }
    const themeButton = document.querySelector("[data-theme-toggle]");
    const themeApi = window.dishariTheme;
    if (themeButton && themeApi) {
        const root = document.documentElement;
        const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
        const applyTheme = (theme) => {
            root.dataset.theme = theme;
            themeButton.setAttribute("aria-checked", String(theme === "dark"));
        };
        applyTheme(root.dataset.theme === "dark" ? "dark" : "light");
        themeButton.hidden = false;
        requestAnimationFrame(() => requestAnimationFrame(() => themeButton.classList.add("is-ready")));
        themeButton.addEventListener("click", () => {
            const theme = root.dataset.theme === "dark" ? "light" : "dark";
            applyTheme(theme);
            try {
                localStorage.setItem(themeApi.STORAGE_KEY, theme);
            }
            catch {
                // The choice still applies for this page view when storage is blocked.
            }
        });
        systemDark.addEventListener("change", (event) => {
            if (!themeApi.readSavedTheme())
                applyTheme(event.matches ? "dark" : "light");
        });
    }
    const target = document.querySelector("[data-rotate]");
    const source = document.getElementById("hero-phrases");
    if (target && source) {
        let phrases;
        try {
            phrases = JSON.parse(source.textContent ?? "null");
        }
        catch {
            phrases = [];
        }
        if (Array.isArray(phrases) &&
            phrases.length > 1 &&
            phrases.every((phrase) => typeof phrase === "string")) {
            target.setAttribute("aria-live", "off");
            const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
            if (reducedMotion) {
                let index = 0;
                setInterval(() => {
                    index = (index + 1) % phrases.length;
                    target.textContent = phrases[index];
                }, 4000);
            }
            else {
                target.classList.add("is-typing");
                void (async () => {
                    let index = 0;
                    while (true) {
                        await sleep(2200);
                        const current = phrases[index];
                        for (let count = current.length; count >= 0; count--) {
                            target.textContent = current.slice(0, count);
                            await sleep(45);
                        }
                        index = (index + 1) % phrases.length;
                        const next = phrases[index];
                        for (let count = 1; count <= next.length; count++) {
                            target.textContent = next.slice(0, count);
                            await sleep(85);
                        }
                    }
                })();
            }
        }
    }
})();
