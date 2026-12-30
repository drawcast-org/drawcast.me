# Drawcast

**An animated whiteboard for ChatGPT and Claude.**

Ask a chat assistant how DNS works and you get five paragraphs. Ask a person and they pick up a marker:
a box for the browser, one for the site, an arrow for the question, and they talk while they draw.
Drawcast gives the assistant the marker.

Drawcast is an MCP server. The model writes a short script of what to say and what to draw, Drawcast
checks it, and the whiteboard plays right in the chat, with each sentence as a caption.

![A browser asks a DNS resolver for example.com, gets 93.184.216.34 back, then connects to the site](promo/dns.gif)

<sub>[examples/dns.drawcast.json](examples/dns.drawcast.json), drawn by Drawcast with its captions.</sub>

## Try it

- **Claude:** add [Drawcast from the connector directory](https://claude.ai/directory/connectors/drawcast), where
  it is a community connector.
- **ChatGPT and other apps:** add `https://drawcast.me/mcp` as a custom connector.

Drawcast needs no account, and there is nothing to install. Then ask for an explanation:

> Use Drawcast to explain how DNS works.

The model reads the guide, writes a script and calls `show_drawcast`. Drawcast checks the script, and the
model fixes anything the check reports. The whiteboard plays as an MCP App in Claude and as an app in
ChatGPT. Nothing is rendered on a server: the page in the chat draws the frames. The viewer can pause and
seek, and hears the captions read aloud: Chinese by [mili-tts](https://github.com/kevinzhow/mili-tts) and English
by [Darian](https://github.com/AustinAWay/Darian-Voice), small voices that run in the page, and other languages by the browser's own speech synthesis. The download
button saves the whiteboard as an MP4: it opens drawcast.me/export in a new tab with the script in the link's
fragment, which the browser never sends to the server, and that tab makes the video on the viewer's device,
with the captions drawn in and, as its sound, any recorded narration or those voices.

## What the model writes

A script is a list of steps. Each step says a sentence and draws what the sentence is about:

```json
{
  "drawcast": 1,
  "steps": [
    {"say": "A sender prepares a message for the receiver.", "do": [
      {"at": "sender", "add": {"id": "a", "type": "rectangle", "x": 170, "y": 255, "width": 220, "height": 100, "label": "Sender", "color": "blue"}},
      {"at": "receiver", "add": {"id": "b", "type": "rectangle", "x": 890, "y": 255, "width": 220, "height": 100, "label": "Receiver", "color": "teal"}}
    ]},
    {"say": "The link carries the message across.", "do": [
      {"at": "link", "add": {"id": "link", "type": "arrow", "from": "a", "to": "b"}},
      {"at": "across", "send": "link"}
    ]}
  ]
}
```

`at` ties a drawing to a phrase. When the caption reaches "receiver", the receiver appears. At "across",
a dot runs along the link. Each sentence is timed by an estimate of how long it takes to say, and with
sound on, the picture waits for the voice to finish a sentence.

Scripts stay small, which matters when a model writes them. The DNS example above is 716 tokens. Its
finished canvas saved as an Excalidraw scene is 3,025 tokens, with no narration or timing in it.

## What it can draw

Shapes, arrows, text and inline SVG in Excalidraw's hand-drawn style, with handwriting fonts for English
and Chinese. Pie charts, function plots with parameters that move, LaTeX formulas that write themselves
out, camera moves, a laser pointer, and signals that travel along arrows.

| Example | What it shows |
| --- | --- |
| [What happens when you type a URL](examples/dns.drawcast.json) | Boxes, arrows and a pointer, each cued to a phrase |
| [Why a cache helps](examples/cache.drawcast.json) | Redrawing a design, then zooming in on the part that matters |
| [二分查找](examples/binary-search.drawcast.json) | Binary search, narrated in Mandarin |
| [The Pythagorean theorem](examples/pythagoras.drawcast.json) | A proof drawn with lines and typeset formulas |
| [Why the bell curve hides a pi](examples/gaussian-integral.drawcast.json) | A derivation, formula by formula |

## Tools

| Tool | What it does |
| --- | --- |
| `read_drawcast_guide` | Returns the quick start, or named topics of the script format |
| `show_drawcast` | Checks a script and plays it in the chat as an animated whiteboard |

## Learn more

The model's quick start is [docs/mcp.md](docs/mcp.md) followed by [docs/guide.md](docs/guide.md), and
the whole script format is in [docs/format.md](docs/format.md). The connector's privacy policy is at
[drawcast.me/privacy](https://drawcast.me/privacy). To work on Drawcast itself, see
[CONTRIBUTING.md](CONTRIBUTING.md).

Looking for the `drawcast` command that rendered MP4s? It's no longer developed here, and new versions
aren't published to npm. Versions already on npm keep working.

Drawcast is [MIT licensed](LICENSE). It draws with Excalidraw and typesets with MathJax.
