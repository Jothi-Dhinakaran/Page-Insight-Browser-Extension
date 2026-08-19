# Privacy README — Page Insight

## What this extension does
Page Insight analyzes the **currently active tab** to show:
- Page type (e.g., News Article, Product Page, Blog Post)
- Sentiment (Positive / Negative / Neutral)
- A one-line summary

## What data is collected
- **Only visible text** on the page you are currently viewing, extracted via the DOM at the moment you click "Analyze this page."
- Hidden elements (`display: none`, zero-size, zero-opacity), `<script>`, `<style>`, and `<iframe>` content are explicitly excluded from extraction.
- **Images and media are never analyzed.** `<img>`, `<picture>`, `<video>`, `<audio>`, `<canvas>`, `<svg>`, `<object>`, and `<embed>` elements — including any `alt` or `title` attribute text on them — are excluded from extraction entirely. Only rendered, readable words are sent for analysis.
- The page title and visible text (truncated to ~6,000 characters) are sent to the Gemini API for analysis.

## What is never collected
- No browsing history.
- No data from tabs other than the one you're actively viewing.
- No cookies, form inputs, passwords, or authentication tokens.
- No automatic/background scraping — extraction **only** runs when you click the "Analyze this page" button. The extension has no `content_scripts` that run automatically on page load.

## Storage
- Nothing is written to `chrome.storage`, local disk, or any database.
- Each analysis is stateless: extracted text and results exist only in the popup's memory and disappear when the popup closes.
- No analytics, telemetry, or usage tracking is included in this extension.

## Where data goes
- Extracted text is sent directly over HTTPS to Google's `generativelanguage.googleapis.com` (Gemini API) for analysis.
- No other third parties receive this data.
- (Production note: for a real release, the API key should live behind a backend proxy you control, rather than in client-side extension code, so it can't be extracted from the extension package.)

## Page eligibility ("public pages only")
The extension refuses to run on:
- `chrome://`, `chrome-extension://`, `edge://`, `about:`, `devtools://`, `view-source:`, and `file://` pages.

It does **not** currently detect login-walled/private application pages (e.g., a logged-in email inbox) beyond the URL-scheme check above — users should avoid running it on pages containing sensitive personal data. A future improvement would be a domain denylist/allowlist for common private services.

## Permissions used
- `activeTab` — lets the extension read the current tab only when the user invokes it.
- `scripting` — used to inject the read-only text-extraction function on click.
- `host_permissions` for `generativelanguage.googleapis.com` — required to send the analysis request.

No broader host permissions (e.g., `<all_urls>` background access) are requested.

## Browser compatibility
Built on Manifest V3, the current standard for both Google Chrome and Microsoft Edge (Edge is Chromium-based and uses the same extension platform). No code changes are required between the two browsers — the same unpacked folder loads and runs identically via:
- Chrome: `chrome://extensions` → Developer mode → Load unpacked
- Edge: `edge://extensions` → Developer mode → Load unpacked
