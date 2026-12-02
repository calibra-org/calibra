# The dev machine: WSL 2

How to keep a Raayti dev machine fast and inside its memory for a whole working day. Written for the owner's Windows + WSL 2 box (8 CPUs, 48 GB given to WSL), which once ran out of RAM; the rules hold for any machine. Background and numbers: [the round 2 plan](performance-round-2.md) §2.1 and [workstream C's results](performance-round-2/c-dev-loop.md).

## Where the memory goes

A spin runs the API, the queue worker, three `next dev` servers and about ten containers. The `next dev` servers dominate:

- After a 30-page session, the admin dev server holds about 4–5 GB RSS, the storefront 5–6 GB and the console about 2.5 GB.
- Only about 0.3–0.6 GB of that is JavaScript heap (the storefront peaks near 2.4 GB while it compiles the home page). The rest is Turbopack's native memory: the module graph of every page that has been opened in this session.
- Spin caps each dev server's heap at 4 GB (`SPIN_NEXT_DEV_HEAP_MB` changes it), and the memory guard restarts an idle dev server above 6 GB RSS. Restarts are warm: the server persists its Turbopack cache when it stops (packages/spin/README.md).

## `.wslconfig`

`C:\Users\<you>\.wslconfig`, then `wsl --shutdown` from PowerShell to apply it.

```ini
[wsl2]
memory=48GB          # leave Windows at least 8–12 GB; WSL never needs every byte you own
processors=8
swap=8GB             # a cushion, not working memory: if swap is busy, close something

[experimental]
sparseVhd=true
autoMemoryReclaim=dropCache
```

- **`autoMemoryReclaim=dropCache`, not `gradual`.** With `gradual`, Linux kept about 25 GB of page cache that Windows could not get back; `dropCache` returns it to Windows as soon as WSL goes idle. The page cache refills from disk in seconds when it is needed again.
- **`memory`**: WSL takes what you give it from Windows, and Chrome, the IDE and Docker Desktop's own VM live on the Windows side. Size it so both sides fit.

## Keep the repo on Linux's disk

The repo lives on WSL's ext4 (`~/calibra-org/…`), never under `/mnt/c`. Turbopack watches and reads thousands of files; across the 9P bridge to Windows every one of those reads is many times slower, and file watching is unreliable.

## Habits that keep a long day fast

- **One dev server per app.** Each `next dev` holds its own Turbopack graph; two admin dev servers cost twice the memory. Use the spin's servers, or stop the spin before running `pnpm dev` by hand.
- **Close tabs you no longer need.** Turbopack keeps the graph of every page a browser tab still has open (HMR keeps it live). Twenty forgotten admin tabs hold twenty pages' worth of compiled modules.
- **Clean up finished worktrees.** Each worktree carries its own `node_modules` links, `.next` caches and, if it ran a spin, its own containers and volumes. With 30+ worktrees on the machine that adds up to tens of GB of disk and, if their spins are still up, several GB of RAM:

  ```sh
  pnpm spin list                               # what is running where
  pnpm spin stop <slug> --purge --remove       # stop it, drop its volumes, remove the worktree
  git worktree prune                           # forget worktrees whose folder is gone
  ```

- **Wipe a Turbopack cache that has grown huge.** The cache lives in `apps/<app>/.next/dev/cache/turbopack` and is safe to delete while that app's dev server is stopped; the next start compiles cold once and the cache rebuilds. It grows by about 10 MB per session in which the code changed under it (a branch switch, a rebase), so a few hundred MB is normal and several GB is worth a wipe. Turbopack's own garbage collection (`turbopackGc`) did not slow that growth in our measurements, so it is off. Check the sizes with:

  ```sh
  du -sh apps/*/.next/dev/cache/turbopack
  ```

## Antivirus

Microsoft Defender scans files Windows touches, including WSL's virtual disk as Windows sees it. Before adding any exclusion, record what Defender actually spends its time on while you reproduce a slow compile, then look at the top files and processes:

```powershell
New-MpPerformanceRecording -RecordTo C:\temp\defender.etl   # reproduce the slow step, then press Enter
Get-MpPerformanceReport -Path C:\temp\defender.etl -TopFiles 20 -TopProcesses 10
```

Exclude only what the recording shows is hot (for example the WSL virtual disk folder, or `node.exe` / `docker` processes), and only on a machine whose owner accepts that trade-off. An exclusion is a hole in the scanner, not a free speed-up.

## Quick checks

```sh
free -g                                          # "available" is what matters, not "free"
ps -eo pid,rss,args --sort=-rss | head -15       # the biggest processes, RSS in KB
du -sh apps/*/.next/dev/cache/turbopack          # Turbopack's disk caches
docker stats --no-stream                         # container memory
```
