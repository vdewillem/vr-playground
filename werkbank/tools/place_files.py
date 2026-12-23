#!/usr/bin/env python3
"""place_files.py MAP ROOT: copies read_file blobs from /tmp/claude-tool-results to ROOT/<path>, matched by sha256.
MAP: lines '<sha256> <path in artifact>' (both are in the read_file/list_files summary)."""
import sys,os,glob,hashlib,shutil
have={}
for f in glob.glob('/tmp/claude-tool-results/**/*blob*',recursive=True):
    have[hashlib.sha256(open(f,'rb').read()).hexdigest()]=f
bad=0
for l in open(sys.argv[1]):
    if not l.strip(): continue
    s,p=l.split()
    m=[f for h,f in have.items() if h.startswith(s)]
    if len(m)!=1: print('MISSING',p); bad=1; continue
    d=os.path.join(sys.argv[2],p); os.makedirs(os.path.dirname(d),exist_ok=True); shutil.copy(m[0],d)
sys.exit(bad)
