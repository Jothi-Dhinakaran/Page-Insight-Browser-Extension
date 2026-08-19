// ---- CONFIG ----
// Paste your Gemini API key here for local testing/demo only.
// Get a free key at https://aistudio.google.com/apikey
// NEVER ship a real extension with a hardcoded key like this —
// in production, route this call through your own backend proxy
// so the key never lives in client-side code.
console.log(API_KEY); // now available since config.js loaded first
const GEMINI_API_KEY = "API_KEY";
// Model confirmed available via AI Studio's "Get code" panel for this account.
// If this ever 404s again, recheck AI Studio (aistudio.google.com) → pick a
// model in the dropdown → click "Get code" → copy the exact model string shown.
const MODEL = "gemini-3.6-flash";
const MAX_CHARS = 6000; // trim page text before sending, keeps latency down

const analyzeBtn = document.getElementById("analyzeBtn");
const statusEl = document.getElementById("status");
const resultsEl = document.getElementById("results");
const pageTypeEl = document.getElementById("pageType");
const sentimentEl = document.getElementById("sentiment");
const summaryEl = document.getElementById("summary");

// Pages we should never try to analyze (privacy / not-a-real-page reasons)
const BLOCKED_PREFIXES = [
  "chrome://", "chrome-extension://", "about:", "edge://",
  "devtools://", "view-source:", "file://"
];

analyzeBtn.addEventListener("click", runAnalysis);

async function runAnalysis() {
  setStatus("", false);
  resultsEl.classList.add("hidden");
  analyzeBtn.disabled = true;

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || BLOCKED_PREFIXES.some(p => tab.url.startsWith(p))) {
      throw new Error("This page can't be analyzed (not a public webpage).");
    }

    setSpinner("Reading page content…");
    const pageText = await extractVisibleText(tab.id);

    if (!pageText || pageText.trim().length < 40) {
      throw new Error("Couldn't find enough visible text on this page.");
    }

    setSpinner("Analyzing with Gemini…");
    const insight = await analyzeWithGemini(pageText, tab.title || "");

    renderResults(insight);
    setStatus("Done — nothing was saved.", false);
  } catch (err) {
    console.error(err);
    setStatus(err.message || "Something went wrong.", true);
  } finally {
    analyzeBtn.disabled = false;
  }
}

// Injects a function into the active tab to pull visible text only.
// Runs only on explicit user click — never automatically.
async function extractVisibleText(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      function isVisible(el) {
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }

      // Tags whose content is never real page text — media, code delivery,
      // and embedded documents are all excluded so only genuine written
      // content (paragraphs, headings, lists, captions typed as text) is read.
      const skipTags = new Set([
        "SCRIPT", "STYLE", "NOSCRIPT", "IFRAME", "SVG", "IMG", "IMAGE",
        "PICTURE", "VIDEO", "AUDIO", "CANVAS", "OBJECT", "EMBED", "SOURCE"
      ]);
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let text = "";
      let node;
      while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (!parent || skipTags.has(parent.tagName)) continue;
        if (parent.closest("script, style, noscript, iframe, svg, img, picture, video, audio, canvas")) continue;
        if (!isVisible(parent)) continue;
        const chunk = node.textContent.replace(/\s+/g, " ").trim();
        if (chunk) text += chunk + " ";
      }
      // Explicitly does NOT read alt text, title attributes, or any image
      // metadata — only text nodes that render as visible words on the page.
      return text.trim();
    }
  });
  return result;
}

async function analyzeWithGemini(pageText, pageTitle) {
  const trimmed = pageText.slice(0, MAX_CHARS);

  const systemPrompt = `You classify and summarize webpage content based ONLY on the text provided. You are never shown images — base every judgment strictly on the written words.

Classify the content type using ONE of these exact labels (pick the closest match):
News Article, Blog Post, Product Page, Documentation, Forum Thread, Academic/Research, Social Media Post, Portfolio/Personal Site, Landing Page, Reference/Wiki, Opinion/Editorial, Other.

Classify sentiment as exactly one of: Positive, Negative, Neutral.

Write a summary as exactly one clear, professional sentence (no more than 25 words).

Respond with ONLY a raw JSON object — no markdown fences, no preamble, no explanation — matching exactly this shape:
{"pageType": "one of the exact labels above", "sentiment": "Positive, Negative, or Neutral", "summary": "one concise professional sentence"}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY
    },
    body: JSON.stringify({
      system_instruction: {
        parts: [{ text: systemPrompt }]
      },
      contents: [
        {
          role: "user",
          parts: [{ text: `Page title: ${pageTitle}\n\nVisible page text:\n${trimmed}` }]
        }
      ],
      generationConfig: {
        maxOutputTokens: 1024,
        thinkingConfig: {
          thinkingLevel: "low"
        },
        responseMimeType: "application/json"
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`API error (${response.status}): ${errText.slice(0, 150)}`);
  }

  const data = await response.json();

  // Filter out any "thought" parts — only keep the actual answer text.
  const raw = (data.candidates?.[0]?.content?.parts || [])
    .filter(p => !p.thought)
    .map(p => p.text || "")
    .join("")
    .trim();

  if (!raw) {
    // Nothing usable came back — surface the finish reason if present,
    // which usually explains why (e.g. cut off by the token limit).
    const reason = data.candidates?.[0]?.finishReason;
    throw new Error(reason ? `No response text returned (reason: ${reason}).` : "No response text returned.");
  }

  // Defensive cleanup: strip markdown fences if present, then extract
  // just the {...} object in case there's any stray text around it.
  let cleaned = raw.replace(/^```json\s*|^```\s*|```$/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    cleaned = cleaned.slice(start, end + 1);
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    console.error("Raw model output that failed to parse:", raw);
    throw new Error("Couldn't parse the analysis result.");
  }
}

function renderResults({ pageType, sentiment, summary }) {
  pageTypeEl.innerHTML = `<span class="type-badge">${pageType || "Other"}</span>`;
  summaryEl.textContent = summary || "No summary available.";

  const s = (sentiment || "Neutral").toLowerCase();
  const cls = s.includes("pos") ? "sentiment-positive"
            : s.includes("neg") ? "sentiment-negative"
            : "sentiment-neutral";
  sentimentEl.innerHTML = `<span class="sentiment-badge ${cls}">${sentiment || "Neutral"}</span>`;

  resultsEl.classList.remove("hidden");
}

function setSpinner(msg) {
  statusEl.innerHTML = `<span class="spinner"></span>${msg}`;
}

function setStatus(msg, isError) {
  statusEl.style.color = isError ? "#f87171" : "";
  statusEl.textContent = msg;
}
