# Git

The **Git** area shows your repositories and what each one needs: files to commit, commits to push or pull, conflicts to resolve. It also knows which servers run them.

It uses the `git` on your computer, with your settings, your credentials and your hooks.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../screenshots/git-dark.png">
  <img src="../screenshots/git-light.png" alt="The list of repositories, with what each one needs">
</picture>

## Your repositories

A [local site](sites.md) whose folder is a repository is there by itself. For the others, **Add a folder** or **Clone**.

**Fetch all** asks every remote what is new. The number on the Git icon counts the repositories with commits to push.

## Commit

**Changes** lists what is different, with the diff beside it.

- **Stage** a file, a hunk, or only some lines. With nothing staged, the button stages everything and commits.
- **Amend** changes the last commit.
- Cipi stops you before you commit a `.env` file or something that looks like a key or a token. A secret that was pushed has to be replaced.
- **Discard** asks first, because Git keeps no copy.

## Pull, push, branches

**Pull** and **Push** are at the top of every repository, with how many commits each would move. A push the remote refuses says why, and what to do.

**Branches** creates, switches, merges, renames and deletes. If your changes are in the way of a switch, Cipi offers to stash them. A branch with commits that are nowhere else is not deleted without telling you.

When a merge or a rebase conflicts, each file shows both sides, and you take one, the other, or both. **Abort** puts everything back as it was.

**History** reads and searches the commits. **Stashes** keeps what you put aside.

## Your servers

The **Servers** tab finds the apps built from this repository on [your servers](servers.md), and says for each one:

- which branch it deploys, and which commit is live;
- whether it is **up to date** or **behind its branch**.

**Deploy** first shows the commits it would bring. **Preview** puts a branch online at its own address, on servers that support it.

A server deploys what is on the remote, so push first.
