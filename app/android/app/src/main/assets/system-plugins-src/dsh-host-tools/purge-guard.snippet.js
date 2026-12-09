/* __DSH_PURGE_GUARD_BEGIN__ */
		/*
		 * 面板偶发消失的自动恢复（无需重启引擎）。
		 * 挂在 window 上，模块被 client-hmr 拆掉（fiber teardown）后依然活着：
		 *   1) 拆掉 / UI 曾出现又消失 → 先 entries.retry()（页面内重导）；
		 *   2) 再 POST /dsh-purge/selfheal，让服务端 bump 自己的 client.js mtime，
		 *      client-hmr 下一轮 poll 就会发 rebuilt + graph 帧，页面重新 import；
		 *   3) 连续失败后弹一个纯 DOM 恢复条（重试 / 重载页面），不依赖 React 与宿主槽位。
		 * 宿主 release 与页面 boot release 不一致时 retry 是空操作，只能靠 2) 和 3)。
		 */
		const PURGE_GUARD_KEY = "__DSH_PURGE_GUARD__";
		const PURGE_GUARD_TICK_MS = 2000;
		const PURGE_GUARD_LOST_TICKS = 3;
		const PURGE_GUARD_CHIP_AFTER = 3;
		const PURGE_GUARD_MAX_ATTEMPTS = 8;

		function purgeGuardEntries(ctx) {
			try {
				const m = ctx && (ctx.modules || (typeof ctx.get === "function" ? ctx.get("modules") : null));
				const e = m && m.entries;
				return e && typeof e.retry === "function" ? e : null;
			} catch { return null; }
		}
		function purgeGuardUiPresent() {
			try {
				return !!document.querySelector(".dshp-dock, .dshp-launch, .dshp-hero-chip, .dshp-tab-chip");
			} catch { return true; }
		}
		function purgeGuardUrl(p) {
			try { return new URL(p, window.location.origin).toString(); } catch { return p; }
		}
		function purgeGuardSelfheal(g) {
			try {
				return fetch(purgeGuardUrl("/dsh-purge/selfheal"), {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "{}",
				}).then((r) => {
					g.lastStatus = r && r.status;
					/* 401 = 浏览器会话 cookie 过期（cookieMaxAgeDays）。页面内任何恢复都无解，
					 * 只能重新打开 dsh web 打印的带 token 链接。 */
					if (g.lastStatus === 401) g.authExpired = true;
					return r.json();
				}).catch(() => null);
			} catch { return Promise.resolve(null); }
		}
		function purgeGuardHideChip(g) {
			try { if (g.chip && g.chip.parentNode) g.chip.parentNode.removeChild(g.chip); } catch { /* ignore */ }
			g.chip = null;
		}
		function purgeGuardChip(g) {
			try {
				const text = g.authExpired
					? "dsh-purge 面板未加载 · 登录已过期，请重新打开 dsh web 打印的链接"
					: "dsh-purge 面板未加载";
				if (g.chip && g.chip.isConnected) {
					if (g.chip.children[0]) g.chip.children[0].textContent = text;
					return g.chip;
				}
				if (!document.body) return null;
				const box = document.createElement("div");
				box.className = "dshp-guard-chip";
				box.setAttribute("data-testid", "dsh-purge-guard-chip");
				box.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:10150;display:flex;gap:8px;align-items:center;padding:8px 10px;border-radius:10px;background:#1a1a1a;color:#eee;border:1px solid #444;font:12px/1.4 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35)";
				const label = document.createElement("span");
				label.textContent = text;
				const mk = (text) => {
					const b = document.createElement("button");
					b.type = "button";
					b.textContent = text;
					b.style.cssText = "border:1px solid #555;background:transparent;color:inherit;border-radius:6px;padding:3px 8px;cursor:pointer;font:inherit";
					return b;
				};
				const retry = mk("重试");
				retry.addEventListener("click", () => {
					g.attempts = 0;
					g.nextAt = 0;
					g.lostTicks = PURGE_GUARD_LOST_TICKS;
					purgeGuardRecover(g);
				});
				const reload = mk("重载页面");
				reload.addEventListener("click", () => { try { window.location.reload(); } catch { /* ignore */ } });
				box.append(label, retry, reload);
				document.body.appendChild(box);
				g.chip = box;
				return box;
			} catch { return null; }
		}
		function purgeGuardRecover(g) {
			let retried = false;
			try {
				if (g.entries && typeof g.entries.retry === "function") {
					const p = g.entries.retry();
					if (p && typeof p.then === "function") p.then(() => {}, () => {});
					retried = true;
				}
			} catch { /* ignore */ }
			const healed = purgeGuardSelfheal(g);
			g.log.push({ at: Date.now(), retried, selfheal: true });
			if (g.log.length > 20) g.log.shift();
			return healed;
		}
		function purgeGuardTick(g) {
			try {
				const present = purgeGuardUiPresent();
				if (present) g.seenUi = true;
				const lost = !g.mounted || (g.seenUi && !present);
				g.lostTicks = lost ? g.lostTicks + 1 : 0;
				if (!lost) {
					g.attempts = 0;
					g.nextAt = 0;
					purgeGuardHideChip(g);
					return;
				}
				if (g.lostTicks < PURGE_GUARD_LOST_TICKS) return;
				if (g.authExpired) { purgeGuardChip(g); return; }
				if (g.attempts >= PURGE_GUARD_MAX_ATTEMPTS) { purgeGuardChip(g); return; }
				const now = Date.now();
				if (now < g.nextAt) return;
				g.attempts += 1;
				g.nextAt = now + Math.min(30000, 2000 * Math.pow(2, Math.min(g.attempts, 4)));
				purgeGuardRecover(g);
				if (g.attempts >= PURGE_GUARD_CHIP_AFTER) purgeGuardChip(g);
			} catch { /* guard 自身绝不能抛 */ }
		}
		function installPurgeGuard(ctx) {
			try {
				if (typeof window === "undefined") return;
				const g = window[PURGE_GUARD_KEY] || (window[PURGE_GUARD_KEY] = {
					mounted: false, seenUi: false, entries: null, authExpired: false, lastStatus: 0,
					lostTicks: 0, attempts: 0, nextAt: 0, chip: null, timer: null, log: [],
				});
				g.entries = purgeGuardEntries(ctx) || g.entries;
				g.mounted = true;
				g.authExpired = false;
				g.lastStatus = 0;
				g.lostTicks = 0;
				g.attempts = 0;
				g.nextAt = 0;
				purgeGuardHideChip(g);
				try { ctx.effect(() => () => { g.mounted = false; }, "dsh-purge: guard mount"); } catch { /* ignore */ }
				if (!g.timer) g.timer = window.setInterval(() => purgeGuardTick(g), PURGE_GUARD_TICK_MS);
			} catch { /* ignore */ }
		}
		/* __DSH_PURGE_GUARD_END__ */
