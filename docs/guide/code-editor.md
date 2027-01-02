# The code editor

The **Code** tab of [a site](site-page.md) reads the code as an IDE does: click a class and you are in its file, ask where something is used, rename it everywhere. The keys are the ones of Visual Studio Code.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/code-editor-dark.png">
  <img src="../screenshots/code-editor-light.png" alt="A controller in the editor, with the hierarchy of its class on the left">
</picture>

Nothing is installed for it, and nothing of the site runs: Cipi reads the files. What is open counts as it is on the screen, saved or not.

## Go around the code

| | |
|---|---|
| **Go to where it is defined** | <kbd>⌘</kbd> click (`Ctrl` click) or <kbd>F12</kbd> on a class, a method, a function, a view, a route, a configuration key |
| **Where it is used** | <kbd>⇧F12</kbd>. On a definition, <kbd>⌘</kbd> click does the same |
| **What implements it** | <kbd>⌘F12</kbd> |
| **What it inherits from**, and what inherits from it | <kbd>⌥⇧H</kbd> |
| **What it is** | leave the mouse on it: its signature, its comment, its file |
| **Any class or method of the site** | <kbd>⌘T</kbd> |
| **What is in this file** | <kbd>⇧⌘O</kbd>, or the last tab of the column on the left |
| **Back to where you were** | <kbd>⌃-</kbd>, or the arrows above the file |

While you write, it suggests what there is: the methods of an object, the classes of the project with their `use`, the names of routes, views and settings. Inside the brackets of a call it says what goes there.

### What it understands

- **PHP** in full: types, traits, interfaces, `vendor`, and what Laravel does behind the scenes, such as facades, relations, scopes, `view('…')`, `route('…')`, `config('…')` and Blade components.
- **Go, Rust, JavaScript, TypeScript, Vue, Python, Ruby and Java** by the names and the imports of the project. Where two things have the same name and the code does not say which one it is, you see both, marked **perhaps**.
- The **colours** are there for many more.

For a language with a compiler of its own, a dedicated IDE still knows more: types it works out, macros, mistakes before you run. [It is one click away](#open-in-your-ide).

## Change it everywhere

<kbd>F2</kbd> renames what is under the cursor. <kbd>⌘.</kbd> lists what else can be done there:

- **Rename** a class, a method, a property, a function, a variable. A class takes its file with it, and its `use` lines.
- **Move** a class to another namespace, with its file.
- **Extract** a variable or a method from what is selected.
- **Put the value of a variable in its place.**
- **Write the methods** an interface or an abstract class asks for.
- **Import** a class that is missing, and **put the imports in order**.

What touches one file is done at once, and undone with <kbd>⌘Z</kbd>. What touches several shows every line first: untick the ones to leave as they are. What is only probable, such as a name in a text, is there and not ticked. **Take back** undoes it in all the files together.

## Lay out the code

**Format** at the bottom, or <kbd>⌥⇧F</kbd> (`Ctrl+Shift+I`), puts spaces and lines in order. With **on save** it happens each time you save. It is on for **Go**, which has one way to be written, and off for the others until you want it.

The tool is the one of the project when it has one, and then the one of your computer:

| | |
|---|---|
| Go | goimports, gofmt, gofumpt |
| PHP | Laravel Pint, PHP CS Fixer, PHP CodeSniffer |
| JavaScript, TypeScript, CSS, JSON | Biome, Prettier |
| Vue, HTML, Blade, YAML, Markdown | Prettier. Blade needs its plugin in the project |
| Twig | Twig CS Fixer, Prettier with its plugin |
| Rust | rustfmt, with the edition of the package |
| Python | Ruff, Black |
| Ruby | RuboCop, Standard |
| Java | google-java-format |
| Shell | shfmt |

The sliders beside **on save**, or **Settings › Code editor**, choose for each language: on save or not, which tool, tabs or spaces, the longest line, the quotes, the rules for PHP. They also turn it off for one site, or for all. When a tool is missing you see the command that adds it.

What the project says, in `.prettierrc`, `pint.json`, `rustfmt.toml` and the like, comes before what you choose here. What changes can be undone with <kbd>⌘Z</kbd>. Code with a mistake is not touched: the line is marked.

## Open in your IDE

**Open in …** above the file opens it in your editor, at the same line: PhpStorm, VS Code, VSCodium, Cursor, Windsurf, Zed or Sublime Text, the one chosen in **Settings › Appearance and tools**. With none of them it opens in the text editor of the computer. The arrow beside it has the others, the terminal and the folder.

## The keys

The same list is in the editor, with a search: <kbd>⌘K</kbd> <kbd>⌘S</kbd>. <kbd>⇧⌘P</kbd> finds a command by its name, also the ones without keys.

They go by what is printed on your keyboard. On an Italian one, for example, <kbd>⌘/</kbd> is <kbd>⇧⌘7</kbd>.

In the editor <kbd>⌘K</kbd> is the first half of other keys, as in VS Code. Press it twice to search all of Cipi.

<!-- keys: written from apps/desktop/src/areas/site/code/commands.ts -->

### Editing

| | Mac | Linux |
|---|---|---|
| Cut the line, or the selection | <kbd>⌘X</kbd> | <kbd>Ctrl+X</kbd> |
| Copy the line, or the selection | <kbd>⌘C</kbd> | <kbd>Ctrl+C</kbd> |
| Undo | <kbd>⌘Z</kbd> | <kbd>Ctrl+Z</kbd> |
| Redo | <kbd>⇧⌘Z</kbd> | <kbd>Ctrl+Y</kbd>, <kbd>Ctrl+Shift+Z</kbd> |
| Delete the line | <kbd>⇧⌘K</kbd> | <kbd>Ctrl+Shift+K</kbd> |
| New line below | <kbd>⌘↩</kbd> | <kbd>Ctrl+Enter</kbd> |
| New line above | <kbd>⇧⌘↩</kbd> | <kbd>Ctrl+Shift+Enter</kbd> |
| Move the line up | <kbd>⌥↑</kbd> | <kbd>Alt+Up</kbd> |
| Move the line down | <kbd>⌥↓</kbd> | <kbd>Alt+Down</kbd> |
| Copy the line above | <kbd>⌥⇧↑</kbd> | <kbd>Ctrl+Alt+Shift+Up</kbd> |
| Copy the line below | <kbd>⌥⇧↓</kbd> | <kbd>Ctrl+Alt+Shift+Down</kbd> |
| Comment the lines, or bring them back | <kbd>⌘/</kbd> | <kbd>Ctrl+/</kbd> |
| Comment as a block | <kbd>⌥⇧A</kbd> | <kbd>Ctrl+Shift+A</kbd> |
| Comment the lines | <kbd>⌘K</kbd> <kbd>⌘C</kbd> | <kbd>Ctrl+K</kbd> <kbd>Ctrl+C</kbd> |
| Take the comment away | <kbd>⌘K</kbd> <kbd>⌘U</kbd> | <kbd>Ctrl+K</kbd> <kbd>Ctrl+U</kbd> |
| Indent more | <kbd>⌘]</kbd> | <kbd>Ctrl+]</kbd> |
| Indent less | <kbd>⌘[</kbd> | <kbd>Ctrl+[</kbd> |
| Put the indentation right |  |  |
| Join with the next line | <kbd>⌃J</kbd> |  |
| To upper case |  |  |
| To lower case |  |  |
| Sort the lines, A to Z |  |  |
| Sort the lines, Z to A |  |  |
| Take away the spaces at the ends of lines | <kbd>⌘K</kbd> <kbd>⌘X</kbd> | <kbd>Ctrl+K</kbd> <kbd>Ctrl+X</kbd> |
| Suggest what to write | <kbd>⌃Space</kbd>, <kbd>⌘I</kbd> | <kbd>Ctrl+Space</kbd>, <kbd>Ctrl+I</kbd> |
| What a call takes | <kbd>⇧⌘Space</kbd> | <kbd>Ctrl+Shift+Space</kbd> |
| Lay out the file: gofmt, Pint, Prettier | <kbd>⌥⇧F</kbd> | <kbd>Ctrl+Shift+I</kbd> |
| How the code is laid out |  |  |

### Selecting

| | Mac | Linux |
|---|---|---|
| Select the line | <kbd>⌘L</kbd> | <kbd>Ctrl+L</kbd> |
| Add the next one that is the same | <kbd>⌘D</kbd> | <kbd>Ctrl+D</kbd> |
| Select every one that is the same | <kbd>⇧⌘L</kbd>, <kbd>⌘F2</kbd> | <kbd>Ctrl+Shift+L</kbd>, <kbd>Ctrl+F2</kbd> |
| Add a cursor above | <kbd>⌥⌘↑</kbd> | <kbd>Alt+Shift+Up</kbd> |
| Add a cursor below | <kbd>⌥⌘↓</kbd> | <kbd>Alt+Shift+Down</kbd> |
| A cursor at the end of each line selected | <kbd>⌥⇧I</kbd> | <kbd>Alt+Shift+I</kbd> |
| Take back the last cursor | <kbd>⌘U</kbd> | <kbd>Ctrl+U</kbd> |
| Select more | <kbd>⌃⇧⌘→</kbd> | <kbd>Alt+Shift+Right</kbd> |
| Select less | <kbd>⌃⇧⌘←</kbd> | <kbd>Alt+Shift+Left</kbd> |

### Finding

| | Mac | Linux |
|---|---|---|
| Find | <kbd>⌘F</kbd> | <kbd>Ctrl+F</kbd> |
| Replace | <kbd>⌥⌘F</kbd> | <kbd>Ctrl+H</kbd> |
| Next one found | <kbd>⌘G</kbd>, <kbd>F3</kbd> | <kbd>F3</kbd> |
| One found before | <kbd>⇧⌘G</kbd>, <kbd>⇧F3</kbd> | <kbd>Shift+F3</kbd> |
| Find in every file | <kbd>⇧⌘F</kbd> | <kbd>Ctrl+Shift+F</kbd> |
| Replace in every file | <kbd>⇧⌘H</kbd> | <kbd>Ctrl+Shift+H</kbd> |

### Going around

| | Mac | Linux |
|---|---|---|
| Go to a file | <kbd>⌘P</kbd> | <kbd>Ctrl+P</kbd> |
| Go to a class, a method or a function | <kbd>⌘T</kbd> | <kbd>Ctrl+T</kbd> |
| Go to something in this file | <kbd>⇧⌘O</kbd> | <kbd>Ctrl+Shift+O</kbd> |
| Go to a line | <kbd>⌃G</kbd> | <kbd>Ctrl+G</kbd> |
| Go to where it is defined | <kbd>F12</kbd> | <kbd>F12</kbd> |
| Find where it is used | <kbd>⇧F12</kbd>, <kbd>⌥F12</kbd> | <kbd>Shift+F12</kbd>, <kbd>Alt+F12</kbd> |
| Go to what implements it | <kbd>⌘F12</kbd> | <kbd>Ctrl+F12</kbd> |
| What it inherits from, and what inherits from it | <kbd>⌥⇧H</kbd> | <kbd>Alt+Shift+H</kbd> |
| Say what it is | <kbd>⌘K</kbd> <kbd>⌘I</kbd> | <kbd>Ctrl+K</kbd> <kbd>Ctrl+I</kbd> |
| Back to where you were | <kbd>⌃-</kbd> | <kbd>Ctrl+Alt+-</kbd> |
| Forward again | <kbd>⌃⇧-</kbd> | <kbd>Ctrl+Shift+-</kbd> |
| Go to the matching bracket | <kbd>⇧⌘&#92;</kbd> | <kbd>Ctrl+Shift+&#92;</kbd> |
| Next mistake | <kbd>F8</kbd> | <kbd>F8</kbd> |
| Mistake before | <kbd>⇧F8</kbd> | <kbd>Shift+F8</kbd> |

### Changing the code

| | Mac | Linux |
|---|---|---|
| Rename it everywhere | <kbd>F2</kbd> | <kbd>F2</kbd> |
| What can be done here | <kbd>⌘.</kbd>, <kbd>⌃⇧R</kbd> | <kbd>Ctrl+.</kbd>, <kbd>Ctrl+Shift+R</kbd> |
| Extract a variable |  |  |
| Extract a method |  |  |
| Put the value of the variable in its place |  |  |
| Move the class to another namespace |  |  |
| Write the methods the class is missing |  |  |
| Put the imports in order | <kbd>⌥⇧O</kbd> | <kbd>Alt+Shift+O</kbd> |
| Take back the last change in many files |  |  |

### Files and tabs

| | Mac | Linux |
|---|---|---|
| Save | <kbd>⌘S</kbd> | <kbd>Ctrl+S</kbd> |
| Save everything | <kbd>⌥⌘S</kbd> | <kbd>Ctrl+K</kbd> <kbd>S</kbd> |
| Close the tab | <kbd>⌘W</kbd> | <kbd>Ctrl+W</kbd> |
| Close the other tabs | <kbd>⌥⌘T</kbd> |  |
| Close every tab | <kbd>⌘K</kbd> <kbd>⌘W</kbd> | <kbd>Ctrl+K</kbd> <kbd>Ctrl+W</kbd> |
| Open again the tab closed last | <kbd>⇧⌘T</kbd> | <kbd>Ctrl+Shift+T</kbd> |
| Keep the tab open | <kbd>⌘K</kbd> <kbd>↩</kbd> | <kbd>Ctrl+K</kbd> <kbd>Enter</kbd> |
| Next tab | <kbd>⌃⇥</kbd>, <kbd>⇧⌘]</kbd>, <kbd>⌥⌘→</kbd> | <kbd>Ctrl+Tab</kbd>, <kbd>Ctrl+PageDown</kbd> |
| Tab before | <kbd>⌃⇧⇥</kbd>, <kbd>⇧⌘[</kbd>, <kbd>⌥⌘←</kbd> | <kbd>Ctrl+Shift+Tab</kbd>, <kbd>Ctrl+PageUp</kbd> |
| Copy the path of the file | <kbd>⌘K</kbd> <kbd>P</kbd> | <kbd>Ctrl+K</kbd> <kbd>P</kbd> |
| Copy the path from the folder of the site | <kbd>⌥⇧⌘C</kbd> | <kbd>Ctrl+Alt+Shift+C</kbd> |
| Show the file in its folder | <kbd>⌘K</kbd> <kbd>R</kbd> | <kbd>Ctrl+K</kbd> <kbd>R</kbd> |
| Open in your IDE, at this line | <kbd>⌥⌘O</kbd> | <kbd>Ctrl+Alt+O</kbd> |
| Open in the text editor of the computer |  |  |
| Open the folder in the terminal of the computer |  |  |

### View

| | Mac | Linux |
|---|---|---|
| All the commands | <kbd>⇧⌘P</kbd>, <kbd>F1</kbd> | <kbd>Ctrl+Shift+P</kbd>, <kbd>F1</kbd> |
| Keyboard shortcuts of the editor | <kbd>⌘K</kbd> <kbd>⌘S</kbd> | <kbd>Ctrl+K</kbd> <kbd>Ctrl+S</kbd> |
| The files | <kbd>⇧⌘E</kbd> | <kbd>Ctrl+Shift+E</kbd> |
| What changed since the last commit | <kbd>⌃⇧G</kbd> | <kbd>Ctrl+Shift+G</kbd> |
| What is in this file |  |  |
| Show or hide the side column | <kbd>⌘B</kbd> | <kbd>Ctrl+B</kbd> |
| Show or hide the terminal | <kbd>⌃&#96;</kbd>, <kbd>⌘J</kbd> | <kbd>Ctrl+&#96;</kbd>, <kbd>Ctrl+J</kbd> |
| New terminal | <kbd>⌃⇧&#96;</kbd> | <kbd>Ctrl+Shift+&#96;</kbd> |
| Wrap long lines | <kbd>⌥Z</kbd> | <kbd>Alt+Z</kbd> |
| Fold | <kbd>⌥⌘[</kbd> | <kbd>Ctrl+Shift+[</kbd> |
| Unfold | <kbd>⌥⌘]</kbd> | <kbd>Ctrl+Shift+]</kbd> |
| Fold everything | <kbd>⌘K</kbd> <kbd>⌘0</kbd> | <kbd>Ctrl+K</kbd> <kbd>Ctrl+0</kbd> |
| Unfold everything | <kbd>⌘K</kbd> <kbd>⌘J</kbd> | <kbd>Ctrl+K</kbd> <kbd>Ctrl+J</kbd> |
| Give what is selected to the assistant | <kbd>⌃⌘I</kbd> | <kbd>Ctrl+Alt+I</kbd> |
| Search all of Cipi | <kbd>⌘K</kbd> <kbd>⌘K</kbd> | <kbd>Ctrl+K</kbd> <kbd>Ctrl+K</kbd> |

### With the mouse

| | Mac | Linux |
|---|---|---|
| Go to where it is defined | <kbd>⌘</kbd> <kbd>click</kbd> | <kbd>Ctrl</kbd> <kbd>click</kbd> |
| Add a cursor | <kbd>⌥</kbd> <kbd>click</kbd> | <kbd>Alt</kbd> <kbd>click</kbd> |
| Select a column | <kbd>⇧⌥</kbd> <kbd>drag</kbd> | <kbd>Shift+Alt</kbd> <kbd>drag</kbd> |

<!-- /keys -->

## See also

- [The page of a site](site-page.md): the files, the terminals and the assistant around the editor.
- [Git](git.md): review what you changed, and commit it.
- [Security](security.md): the problems found in the code, each at its line.
