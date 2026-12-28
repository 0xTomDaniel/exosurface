#!/usr/bin/python3
"""import-bb-lock.py COMMAND...: runs it so that it can write only in ~/.cache/bb-trial-666 (and /dev, /proc). Kernel lock (Landlock), kept by all it starts. No lock, no start."""
import ctypes, os, sys
L = ctypes.CDLL(None, use_errno=True); ALL = 2|16|32|64|128|256|512|1024|2048|4096|8192|16384
class R(ctypes.Structure): _fields_ = [("fs", ctypes.c_uint64)]
class P(ctypes.Structure): _pack_ = 1; _fields_ = [("ok", ctypes.c_uint64), ("fd", ctypes.c_int32)]
if L.syscall(444, None, 0, 1) < 3: sys.exit("no lock")
r = R(ALL); fd = L.syscall(444, ctypes.byref(r), ctypes.sizeof(r), 0)
if fd < 0: sys.exit("no lock")
for p in [os.path.expanduser("~/.cache/bb-trial-666"), "/dev", "/proc"]:
    f = os.open(p, os.O_PATH | os.O_NOFOLLOW); a = P(ALL, f)
    if L.syscall(445, fd, 1, ctypes.byref(a), 0): sys.exit("no lock " + p)
    os.close(f)
if L.prctl(38, 1, 0, 0, 0) or L.syscall(446, fd, 0): sys.exit("no lock")
os.close(fd); os.execvp(sys.argv[1], sys.argv[1:])
