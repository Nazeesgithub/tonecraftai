# ✦ ToneCraft AI — Chrome Extension

> **Intent-aware writing assistant.** Not just grammar — improve communication clarity, tone, and effectiveness.

---

## 🚀 Quick Setup (3 minutes)

### Step 1 — Get a Free Groq API Key

1. Go to [console.groq.com](https://console.groq.com) and sign up (free)
2. Click **API Keys** → **Create API Key**
3. Copy the key (starts with `gsk_...`)

### Step 2 — Install the Extension

1. Open Chrome and go to `chrome://extensions`
2. Enable **Developer mode** (toggle, top-right)
3. Click **Load unpacked**
4. Select this `tonecraft-ai` folder
5. ToneCraft AI will appear in your extensions bar

### Step 3 — Configure

1. Click the **ToneCraft AI** icon in your Chrome toolbar
2. Select your default writing mode
3. Click **Save Settings**

---

## 🧠 How to Use

1. **Go to any website** — Gmail, LinkedIn, Google Forms, etc.
2. **Click any text field** (textarea, input, or rich editor)
3. Look for the **✦ button** that appears near the field
4. **Click it** → the ToneCraft AI panel opens
5. **Choose your context mode** (Email / Report / Chat / Academic / Business)
6. Click **Analyze Writing**

---

## ✨ Features

| Feature                   | Description                                                 |
| ------------------------- | ----------------------------------------------------------- |
| **Intent-Aware Analysis** | Understands what you're trying to say, not just grammar     |
| **3 Writing Scores**      | Grammar, Clarity, and Professional scores with visual rings |
| **Tone Detection**        | Flags rude, too-casual, or unclear language                 |
| **Explain My Mistake**    | Every issue includes an educational explanation             |
| **3 Rewrite Styles**      | Formal, Short, and Friendly versions of your text           |
| **Apply to Field**        | One-click apply any rewrite directly to the text field      |
| **5 Context Modes**       | Email · Report · Chat · Academic · Business                 |
| **Works Everywhere**      | Gmail, LinkedIn, Google Forms, and standard inputs          |

---

## 🔥 Context Mode Examples

**Same sentence:** `"Send me the file asap"`

| Mode         | Suggestion                                                        |
| ------------ | ----------------------------------------------------------------- |
| **Email**    | "Could you please share the file at your earliest convenience?"   |
| **Chat**     | "Hey, can you send the file soon?"                                |
| **Business** | "Please forward the requested file at your earliest opportunity." |
| **Academic** | "Kindly submit the relevant document when possible."              |

---

## 🔐 Privacy

- Your API key is stored in the extension code for local testing only
- Text is sent to Groq's API for analysis only when you click Analyze
- No data is logged or stored by ToneCraft AI

---

## 🛠️ Tech Stack

- **Manifest V3** Chrome Extension
- **Groq API** with `llama-3.1-70b-versatile`
- Vanilla JS (no frameworks)

---

## 📁 File Structure

```
tonecraft-ai/
├── manifest.json
├── background.js
├── content.js
├── content.css
├── popup.html
├── popup.js
├── popup.css
└── README.md
```
