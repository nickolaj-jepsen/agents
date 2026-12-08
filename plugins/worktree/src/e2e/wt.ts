/**
 * A stand-in for `wt`, which ships with the system config these plugins are wired into, not with
 * this flake: CI has none, and a run must not reach the person's own worktrees. It does what the
 * plugin and the scenarios ask of `wt`, on real git worktrees so the session's branch shows, in
 * `wt`'s layout: `$WT_WORKTREE_ROOT/<repo>/<name>`.
 *
 *   new <name> [base]   open a worktree, creating its branch off `base` (default: HEAD); print its path;
 *                       a branch whose tip is a wip commit comes back as uncommitted changes
 *   cd --main | . | <name>   print the primary checkout, this checkout, or a worktree's path
 *   close <name|path>   commit what is uncommitted as a wip commit, remove the folder, and delete the
 *                       branch when all its commits are in the primary checkout's branch
 *   drop <name>         remove the worktree's folder and its branch, landed or not
 *   list [target] --json   the worktrees as `wt list --json` prints them (the fields the plugin reads;
 *                       a worktree is landed when it is 0 commits ahead of the primary checkout's branch);
 *                       a closed branch with commits outside it is a row with `open` false, no path,
 *                       and `wip` true when its tip is the wip commit; `target` is a name, a path,
 *                       or `.` for the worktree it is run in
 *
 * `--` before a name is skipped, as `wt`'s argument parser does. Every call is a line of `wt.log`
 * beside the root (the run's folder), so a scenario can say which worktrees `wt` made and closed.
 */
export const WT = `#!/bin/sh
set -eu
root=\${WT_WORKTREE_ROOT:?wt stand-in: WT_WORKTREE_ROOT is not set}
echo "$*" >> "$(dirname "$root")/wt.log"
main() { git worktree list --porcelain | sed -n '1s/^worktree //p'; }
under() {
  case "$1" in
    /*) printf '%s\\n' "$1" ;;
    *) printf '%s/%s/%s\\n' "$root" "$(basename "$(main)")" "$1" ;;
  esac
}
verb=\${1:-}
[ "$#" -gt 0 ] && shift
[ "\${1:-}" = -- ] && shift
set -- "$verb" "$@"
case "$verb" in
  new)
    dest=$(under "$2")
    if [ ! -d "$dest" ]; then
      mkdir -p "$(dirname "$dest")"
      if git show-ref --verify --quiet "refs/heads/$2"; then
        git -C "$(main)" worktree add --quiet "$dest" "$2"
        if [ "$(git -C "$dest" log -1 --format=%s)" = wip ]; then git -C "$dest" reset -q --mixed HEAD~1; fi
      else
        git -C "$(main)" worktree add --quiet -b "$2" "$dest" "\${3:-HEAD}"
      fi
    fi
    (cd "$dest" && pwd -P)
    ;;
  cd)
    case "$2" in
      --main) main ;;
      .) git rev-parse --show-toplevel ;;
      *)
        dest=$(under "$2")
        [ -d "$dest" ] || { echo "wt: no worktree named $2" >&2; exit 1; }
        (cd "$dest" && pwd -P)
        ;;
    esac
    ;;
  close)
    dest=$(under "$2")
    [ -d "$dest" ] || { echo "wt: no worktree named '$2'" >&2; exit 1; }
    top=$(main)
    branch=$(git -C "$dest" symbolic-ref --short HEAD)
    if [ -n "$(git -C "$dest" status --porcelain)" ]; then
      git -C "$dest" add -A
      git -C "$dest" -c user.email=wt@example.invalid -c user.name=wt commit -q -m wip
    fi
    git -C "$top" worktree remove --force "$dest"
    if [ "$(git -C "$top" rev-list --count "$(git -C "$top" symbolic-ref --short HEAD)..$branch")" -eq 0 ]; then
      git -C "$top" branch -q -D "$branch"
    fi
    ;;
  drop)
    dest=$(under "$2")
    [ -d "$dest" ] || { echo "wt: no worktree named '$2'" >&2; exit 1; }
    git -C "$(main)" worktree remove --force "$dest"
    git -C "$(main)" branch -q -D "$2"
    ;;
  list)
    # \`--all\` from outside any repository: the repository of the first worktree under the root.
    case " $* " in
      *" --all "*)
        if ! git rev-parse --git-dir >/dev/null 2>&1; then
          d=$(find "$root" -maxdepth 4 -name .git | head -n 1)
          [ -n "$d" ] || { printf '{"version":4,"repos":[]}\n'; exit 0; }
          cd "$(dirname "$d")"
        fi
        ;;
    esac
    target=
    for arg in "$@"; do
      case "$arg" in -*|list) ;; .) target=$(git rev-parse --show-toplevel) ;; *) target=$arg ;; esac
    done
    top=$(main)
    base=$(git -C "$top" symbolic-ref --short HEAD)
    printf '{"version":4,"repos":[{"name":"%s","main":"%s","defaultBranch":"%s","error":null,"worktrees":[' "$(basename "$top")" "$top" "$base"
    sep=
    rows=$(git worktree list --porcelain | awk '/^worktree /{p=$2} /^branch /{b=$2; sub("refs/heads/","",b); print p "\\t" b}')
    while IFS=$(printf '\\t') read -r p b; do
      [ -n "$p" ] || continue
      [ "$p" = "$top" ] && continue
      [ -z "$target" ] || [ "$target" = "$p" ] || [ "$target" = "$(basename "$p")" ] || continue
      dirty=false
      [ -z "$(git -C "$p" status --porcelain)" ] || dirty=true
      ahead=$(git -C "$top" rev-list --count "$base..$b")
      landed=false
      [ "$ahead" -ne 0 ] || landed=true
      printf '%s{"name":"%s","branch":"%s","path":"%s","open":true,"ahead":%s,"behind":0,"landed":%s,"dirty":%s,"wip":false,"idleSeconds":0,"error":null}' "$sep" "$(basename "$p")" "$b" "$p" "$ahead" "$landed" "$dirty"
      sep=,
    done <<WTROWS
$rows
WTROWS
    for b in $(git -C "$top" for-each-ref --format='%(refname:short)' refs/heads); do
      [ "$b" != "$base" ] || continue
      case "$rows" in *"$(printf '\\t')$b"*) continue ;; esac
      ahead=$(git -C "$top" rev-list --count "$base..$b")
      [ "$ahead" -ne 0 ] || continue
      [ -z "$target" ] || [ "$target" = "$b" ] || continue
      wip=false
      [ "$(git -C "$top" log -1 --format=%s "$b")" != wip ] || wip=true
      printf '%s{"name":"%s","branch":"%s","path":null,"open":false,"ahead":%s,"behind":0,"landed":false,"dirty":false,"wip":%s,"idleSeconds":0,"error":null}' "$sep" "$(echo "$b" | tr / -)" "$b" "$ahead" "$wip"
      sep=,
    done
    printf ']}]}\\n'
    ;;
  *) echo "wt stand-in: \${1:-} is not supported" >&2; exit 2 ;;
esac
`;
