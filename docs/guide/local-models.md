# Models on your computer

Claude Code and Codex can work with a model that runs on your computer instead of one that
runs online. Your code goes nowhere, it costs nothing to use, and it works without a
connection. It is also slower and less able than the models that run online: see
[what to expect](#what-to-expect).

The page is **Settings → Local models**. It is also where **See what it can run** leads, in
the accounts of the assistants.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/local-models-dark.png">
  <img src="../screenshots/local-models-light.png" alt="The models for this computer, with the one to start with on top">
</picture>

## Which one

Cipi looks at the chip, the memory and the graphics of your computer, and proposes one
model. For each of them it says how much there is to download, how much memory it takes
while it works, and how fast it should be. Those that do not fit are in a list of their
own.

| Your computer | What to start with |
| --- | --- |
| Mac with an Apple chip and 8 GB | none: a model that fits is not good enough for code |
| 16 GB | MiMo V2.6 9B, for questions and small changes |
| 24 GB | gpt-oss 20B |
| 32 GB | gpt-oss 20B, or Muse Glimmer 1.5 on a Max |
| 36 GB | Qwen3.6 35B, or Qwen3.8 27B on a Max |
| 48 GB | Flint 1.1, or Qwen3.8 27B on a Max |
| 64 GB | Qwen4 35B |
| 96 GB and more | Qwen3 Coder Next |
| Linux, with a graphics card | by the memory of the card, from 12 GB |
| No graphics card, or a Mac with an Intel chip | none: an answer would take minutes |

On a Mac a model can have two thirds of the memory, or three quarters when there are more
than 36 GB. The rest is for everything else you have open.

**Try its speed** has a model read a page and write a few lines, and tells how long it
takes on your computer. That is worth more than any estimate.

## Get one

1. Click **Get it**. The first time, Cipi also gets [Ollama](https://ollama.com), the
   program that runs the models: 200 MB on a Mac. If you have Ollama already, it uses
   yours, from version 0.40.
2. You can go on with your work, and close the page. Cipi tells you when it is ready. If
   you stop it, or the connection drops, **Get it** goes on from where it was.
3. In a conversation, open the menu with the name of the assistant and choose **This
   computer** under Claude Code or Codex. If you have more than one model, choose it beside
   the mode.

The assistant itself has to be installed, and needs no account for this. Cursor only works
with its own models.

Any other model of the [library of Ollama](https://ollama.com/library) is in **Another
model**: write its name, and Cipi says how large it is, whether it can use tools, which the
assistants need, and whether it runs on your computer. Nothing is downloaded before you say
so.

## What to expect

- **It does well** at explaining code, small changes and tests.
- **It falls short** of the models that run online, by far. For a feature across many
  files, or a bug that is hard to find, use one of those. You can change in the middle of a
  conversation: the new one starts from your next message.
- **The first answer is the slowest.** The model is loaded, and reads the instructions of
  the assistant, before the first word. From the second message it only reads what is new.
- **It remembers less**: 64,000 tokens, or 32,000 where the memory is tight. A long
  conversation is summed up sooner.

Cipi gives Claude Code only the tools for files, searches and commands here, because the
description of all of them would be four times as much to read. The
[MCP servers](mcp-servers.md) are left out for the same reason, and the conversation says
so. There is no Autopilot with Claude Code: what checks each action there is a model of
Anthropic.

## The memory, and the disk

A model takes its memory while it works, and gives it back 10 minutes after its last answer.
**Free it now** does it at once. When you close Cipi, what it started closes too. An
Ollama that you started on your own is left alone.

The bin beside a model deletes its files. They are in the usual folder of Ollama,
`~/.ollama/models` or the one in `OLLAMA_MODELS`, so a model you get here is also there
when you use Ollama on your own, and the other way round. **Remove Ollama** takes away the
program Cipi got, and leaves the models.

## What goes out

The models and Ollama come from their makers' servers, `registry.ollama.ai` and
`github.com`, through your [proxy](corporate-networks.md) if you have one. Cipi checks that
Ollama is the file its makers published, and on a Mac their signature too. After that
nothing goes out: Ollama answers only to this computer, with its online models turned off,
and Claude Code runs without its statistics. What a model does with its tools is another
matter: a command that it runs can use the network, as with any assistant.
