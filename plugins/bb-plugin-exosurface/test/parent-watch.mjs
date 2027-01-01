// Preloaded (node --import) into every fixture child a test spawns: the child ends once the test process that spawned it
// is gone, even when that process was SIGKILLed and none of its exit handlers ran. An orphan is re-parented, so its ppid
// changes. SIGTERM first, so the release owner stops its own Pi children; SIGKILL if it is still alive 5 s later.
// Proved on Linux only (the box's platform); together with test/reap.ts's /proc-based sidecar, the cleanup is Linux-scoped.
// WATCH_PID names the test process where something else starts the child, in a session of its own.
const parent = process.ppid, watched = Number(process.env['WATCH_PID']);
const gone = () => { if (!watched) return process.ppid !== parent; try { process.kill(watched, 0); return false; } catch { return true; } };
const watch = setInterval(() => {
  if (!gone()) return;
  clearInterval(watch); process.kill(process.pid, 'SIGTERM');
  setTimeout(() => process.kill(process.pid, 'SIGKILL'), 5000).unref();
}, 250);
watch.unref();
