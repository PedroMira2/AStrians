import json
import pathlib
import re
import sqlite3
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


class TestPhase1StaticAndSecurity(unittest.TestCase):
    def test_all_json_files_valid(self) -> None:
        json_files = sorted(ROOT.rglob("*.json"))
        self.assertGreaterEqual(len(json_files), 14)
        for jf in json_files:
            if "node_modules" in jf.parts:
                continue
            with self.subTest(file=str(jf.relative_to(ROOT))):
                json.loads(jf.read_text(encoding="utf-8"))

    def test_sqlite_schema_parity_and_execution(self) -> None:
        sql_file = (ROOT / "packages/database/src/schema.sql").read_text(encoding="utf-8")
        ts_file = (ROOT / "packages/database/src/schema.ts").read_text(encoding="utf-8")
        match = re.search(r"export const SCHEMA_SQL = `([\s\S]*?)`;", ts_file)
        self.assertIsNotNone(match, "SCHEMA_SQL constant not found in schema.ts")
        embedded_sql = match.group(1)

        def tables_for(sql: str) -> list[str]:
            conn = sqlite3.connect(":memory:")
            conn.executescript(sql)
            rows = [
                r[0]
                for r in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
                ).fetchall()
            ]
            conn.close()
            return rows

        expected_tables = [
            "audit_logs",
            "backups",
            "hosted_projects",
            "invest_runs",
            "media_captures",
            "quarantine_items",
            "scheduled_jobs",
            "settings",
            "sqlite_sequence",
            "sync_state",
            "tasks",
            "voice_generations",
        ]
        self.assertEqual(tables_for(sql_file), expected_tables)
        self.assertEqual(tables_for(embedded_sql), expected_tables)

    def test_no_missing_relative_imports(self) -> None:
        ts_files = [
            f
            for f in list(ROOT.rglob("*.ts")) + list(ROOT.rglob("*.tsx"))
            if "node_modules" not in f.parts
        ]
        self.assertGreaterEqual(len(ts_files), 40)
        missing: list[tuple[str, str]] = []
        for f in ts_files:
            text = f.read_text(encoding="utf-8")
            for m in re.finditer(r"""from\s+["'](\.[^"']+)["']""", text):
                rel = m.group(1)
                base = rel[:-3] if rel.endswith(".js") else rel
                candidates = [f.parent / (base + ext) for ext in (".ts", ".tsx", ".js", ".css")]
                if not any(c.exists() for c in candidates):
                    missing.append((str(f.relative_to(ROOT)), rel))
        self.assertEqual(missing, [])

    def test_security_invariants(self) -> None:
        code_files = [
            f
            for f in list(ROOT.rglob("*.ts")) + list(ROOT.rglob("*.tsx")) + list(ROOT.rglob("*.html"))
            if "node_modules" not in f.parts and "tests" not in f.parts
        ]
        forbidden_patterns = [
            (r"nodeIntegration\s*:\s*true", "nodeIntegration must never be enabled"),
            (r"contextIsolation\s*:\s*false", "contextIsolation must never be disabled"),
            (r"sandbox\s*:\s*false", "sandbox must remain enabled"),
            (r"disable-site-isolation-trials", "site isolation must not be disabled"),
            (r"AQ\.Ab8RN6|AIzaSy[0-9A-Za-z_-]{20,}", "hardcoded API keys are forbidden"),
            (r"\bexecSync\s*\(", "execSync is forbidden; use execFile/spawn"),
        ]
        for f in code_files:
            text = f.read_text(encoding="utf-8")
            for pattern, reason in forbidden_patterns:
                with self.subTest(file=str(f.relative_to(ROOT)), rule=reason):
                    self.assertIsNone(re.search(pattern, text), f"{reason} in {f}")

    def test_no_empty_file_hash_false_positive_in_signatures(self) -> None:
        sig_text = (ROOT / "packages/security-engines/src/signatures.ts").read_text(encoding="utf-8")
        self.assertNotIn(
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
            sig_text,
        )

    def test_all_vitest_suites_present(self) -> None:
        expected_tests = [
            "packages/contracts/tests/validation.test.ts",
            "packages/database/tests/database.test.ts",
            "packages/ai-gateway/tests/aiGateway.test.ts",
            "packages/security-engines/tests/securityEngines.test.ts",
            "packages/security-engines/tests/externalAvBridge.test.ts",
            "packages/host-engines/tests/hostEngines.test.ts",
            "packages/re-core/tests/reCore.test.ts",
            "packages/invest-core/tests/investCore.test.ts",
            "packages/media-capture/tests/mediaCapture.test.ts",
            "packages/cloud-sync/tests/cloudSync.test.ts",
            "apps/desktop/tests/kernelAndPlatform.test.ts",
            "apps/desktop/tests/scheduler.test.ts",
            "apps/desktop/tests/uiDesignSystem.test.ts",
        ]
        for rel in expected_tests:
            with self.subTest(suite=rel):
                self.assertTrue((ROOT / rel).is_file(), f"Missing suite: {rel}")

    def test_ci_workflow_present(self) -> None:
        wf = ROOT / ".github/workflows/ci-and-release.yml"
        self.assertTrue(wf.is_file(), "CI workflow missing")
        text = wf.read_text(encoding="utf-8")
        self.assertIn("ubuntu-latest", text)
        self.assertIn("windows-latest", text)
        self.assertIn("dist:win", text)
        self.assertIn("dist:linux", text)

    def test_design_system_and_accessibility_invariants(self) -> None:
        tokens = (ROOT / "apps/desktop/src/styles/tokens.css").read_text(encoding="utf-8")
        for var in (
            "--nx-bg-canvas",
            "--nx-accent",
            "--nx-accent-fg",
            "--nx-focus-ring",
            "--nx-success",
            "--nx-danger",
            "--nx-text",
            "--nx-shadow-overlay",
            "--nx-radius-sm",
            "--nx-radius-md",
            "--nx-radius-lg",
            "--nx-terminal-error",
        ):
            self.assertIn(var, tokens)
        self.assertIn("color-scheme: light", tokens)
        self.assertIn("color-scheme: dark", tokens)

        css = (ROOT / "apps/desktop/src/index.css").read_text(encoding="utf-8")
        for needle in (
            "prefers-reduced-motion",
            "*:focus-visible",
            ".nx-surface",
            ".nx-overlay",
            ".nx-terminal",
            ".nx-kicker",
            ".nx-kpi",
            ".nx-input",
            "accent-color",
        ):
            self.assertIn(needle, css)

        self.assertTrue((ROOT / "apps/desktop/DESIGN_SYSTEM.md").is_file(), "DESIGN_SYSTEM.md missing")
        self.assertTrue((ROOT / "apps/desktop/src/components/ui/index.ts").is_file(), "ui/index.ts missing")
        panel_tsx = (ROOT / "apps/desktop/src/components/ui/Panel.tsx").read_text(encoding="utf-8")
        self.assertIn("aria-labelledby={titleId}", panel_tsx)

        meter = (ROOT / "apps/desktop/src/components/ui/MeterBar.tsx").read_text(encoding="utf-8")
        self.assertIn('role="progressbar"', meter)

        app_tsx = (ROOT / "apps/desktop/src/App.tsx").read_text(encoding="utf-8")
        self.assertIn('href="#nx-main-content"', app_tsx)
        self.assertIn('id="nx-main-content" tabIndex={-1}', app_tsx)
        self.assertIn("aria-current={active ? 'page' : undefined}", app_tsx)
        self.assertIn("ViewSkeleton", app_tsx)
        self.assertIn("mobileTriggerRef", app_tsx)
        self.assertIn("mobileCloseRef", app_tsx)
        self.assertNotIn("hover:bg-[var(", app_tsx)

        button_tsx = (ROOT / "apps/desktop/src/components/ui/Button.tsx").read_text(encoding="utf-8")
        self.assertIn("aria-busy={loading || undefined}", button_tsx)
        self.assertIn("Loader2", button_tsx)

        palette = (ROOT / "apps/desktop/src/components/CommandPalette.tsx").read_text(encoding="utf-8")
        for needle in ("ArrowDown", "ArrowUp", "aria-activedescendant", 'role="combobox"', 'role="listbox"', "scrollIntoView"):
            self.assertIn(needle, palette)

        dashboard = (ROOT / "apps/desktop/src/views/DashboardView.tsx").read_text(encoding="utf-8")
        self.assertIn("nx-audit-filter", dashboard)
        self.assertIn("aiError", dashboard)

        tabs = (ROOT / "apps/desktop/src/components/ui/Tabs.tsx").read_text(encoding="utf-8")
        for needle in ('role="tablist"', 'role="tab"', "aria-controls=", "buttonRefs", "overflow-x-auto"):
            self.assertIn(needle, tabs)

        filter_pills = (ROOT / "apps/desktop/src/components/ui/FilterPills.tsx").read_text(encoding="utf-8")
        self.assertIn("aria-pressed={active}", filter_pills)

        settings_view = (ROOT / "apps/desktop/src/views/SettingsView.tsx").read_text(encoding="utf-8")
        for needle in ("nx-settings-panel-vault", "nx-modules-search", "requestedTab"):
            self.assertIn(needle, settings_view)

        sys_view = (ROOT / "apps/desktop/src/views/SystemGuardView.tsx").read_text(encoding="utf-8")
        for needle in ("nx-sys-panel-cleaner", "nx-quarantine-search", "nx-startup-search", "FilterPills", "bootError"):
            self.assertIn(needle, sys_view)

        cloud_view = (ROOT / "apps/desktop/src/views/CloudHostView.tsx").read_text(encoding="utf-8")
        self.assertIn("nx-host-search", cloud_view)
        self.assertIn("FilterPills", cloud_view)

        dialog = (ROOT / "apps/desktop/src/components/ui/ConfirmDialog.tsx").read_text(encoding="utf-8")
        self.assertIn('role="alertdialog"', dialog)
        self.assertIn("useModalFocus", dialog)
        self.assertIn('aria-modal="true"', dialog)

        notice = (ROOT / "apps/desktop/src/components/ui/Notice.tsx").read_text(encoding="utf-8")
        self.assertIn("aria-live={tone === 'error' || tone === 'warning' ? 'assertive' : 'polite'}", notice)

        ui_files = list((ROOT / "apps/desktop/src/views").glob("*.tsx")) + list(
            (ROOT / "apps/desktop/src/components").rglob("*.tsx")
        ) + [ROOT / "apps/desktop/src/App.tsx"]
        legacy_classes = (
            "bg-blue-600",
            "dark:bg-slate-900/70",
            "border-slate-200",
            "hover:bg-[var(",
            "hover:text-[var(",
            "rounded-lg",
            "rounded-xl",
            "rounded-2xl",
            "bg-gradient-",
            "backdrop-blur",
            "text-emerald-",
            "text-red-",
        )
        for uf in ui_files:
            content = uf.read_text(encoding="utf-8")
            for legacy in legacy_classes:
                with self.subTest(file=str(uf.relative_to(ROOT)), legacy=legacy):
                    self.assertNotIn(legacy, content, f"Legacy styling {legacy} still in {uf}")

    def test_wcag_aa_contrast_and_form_labels(self) -> None:
        tokens_css = (ROOT / "apps/desktop/src/styles/tokens.css").read_text(encoding="utf-8")

        def parse_block(selector: str) -> dict[str, str]:
            escaped = re.escape(selector)
            m = re.search(rf"{escaped}\s*\{{([\s\S]*?)\}}", tokens_css)
            self.assertIsNotNone(m, f"Missing block {selector}")
            return {k: v.strip() for k, v in re.findall(r"(--nx-[a-z0-9-]+)\s*:\s*([^;]+);", m.group(1))}

        def luminance(hex_color: str) -> float:
            h = hex_color.lstrip("#")
            rgb = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
            lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
            return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

        def contrast(fg: str, bg: str) -> float:
            l1, l2 = luminance(fg), luminance(bg)
            return (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)

        light = parse_block(":root")
        dark = parse_block(".dark")
        self.assertIn("--nx-danger-fill", light)
        self.assertIn("--nx-danger-fill", dark)

        for fg, bg in (
            ("--nx-text-primary", "--nx-bg-surface"),
            ("--nx-text-secondary", "--nx-bg-surface"),
            ("--nx-text-muted", "--nx-bg-surface"),
            ("--nx-text-muted", "--nx-bg-canvas"),
            ("--nx-accent-fg", "--nx-bg-surface"),
            ("--nx-success", "--nx-bg-surface"),
            ("--nx-warning", "--nx-bg-surface"),
            ("--nx-danger", "--nx-bg-surface"),
            ("--nx-info", "--nx-bg-surface"),
            ("--nx-accent-contrast", "--nx-accent"),
            ("--nx-accent-contrast", "--nx-danger-fill"),
        ):
            with self.subTest(theme="light", fg=fg, bg=bg):
                self.assertGreaterEqual(contrast(light[fg], light[bg]), 4.5)
            with self.subTest(theme="dark", fg=fg, bg=bg):
                self.assertGreaterEqual(contrast(dark[fg], dark[bg]), 4.5)

        self.assertGreaterEqual(contrast(dark["--nx-terminal-text"], dark["--nx-terminal-bg"]), 4.5)
        self.assertGreaterEqual(contrast(dark["--nx-terminal-error"], dark["--nx-terminal-bg"]), 4.5)

        for tf in (ROOT / "apps/desktop/src").rglob("*.tsx"):
            txt = tf.read_text(encoding="utf-8")
            for m in re.finditer(r"<(input|select|textarea)\b([\s\S]*?)(?<!=)>", txt):
                attrs = m.group(2)
                ok = ("id=" in attrs) or ("aria-label" in attrs) or ("{...rest}" in attrs)
                with self.subTest(file=str(tf.relative_to(ROOT)), tag=m.group(1)):
                    self.assertTrue(ok, f"Form control missing id/aria-label in {tf}: {attrs[:80]}")


if __name__ == "__main__":
    unittest.main()
