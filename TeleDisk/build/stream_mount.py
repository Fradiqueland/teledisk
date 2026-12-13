"""Build the Windows-only streaming helper from the authenticated upstream Go module.
Use: python build/stream_mount.py <output.exe>  (Go 1.27.5, Windows amd64).
No WinFsp headers, driver changes or C compiler are required.
"""
from pathlib import Path
import os, hashlib, json, subprocess, sys, tempfile, shutil, stat
MODULE='github.com/rclone/rclone@v1.76.1'
CHECKSUM='h1:YreBBzOylSemPwtocvA9+Y1L3W6NbUrLoqqYk4MH2GY='
ENTRY="""package main
import (
 _ "github.com/rclone/rclone/backend/webdav"
 _ "github.com/rclone/rclone/backend/local"
 _ "github.com/rclone/rclone/cmd/cmount"
 _ "github.com/rclone/rclone/cmd/cat"
 _ "github.com/rclone/rclone/cmd/copyto"
 _ "github.com/rclone/rclone/cmd/deletefile"
 _ "github.com/rclone/rclone/cmd/lsf"
 _ "github.com/rclone/rclone/cmd/lsjson"
 _ "github.com/rclone/rclone/cmd/mkdir"
 _ "github.com/rclone/rclone/cmd/moveto"
 _ "github.com/rclone/rclone/cmd/rmdir"
 _ "github.com/rclone/rclone/cmd/version"
 "github.com/rclone/rclone/cmd"
)
func main(){cmd.Main()}
"""
REORDER="""
// TeleDisk: WinFsp can serialize requests on a handle, so waiting for
// a previous offset while holding a request can prevent that offset from
// arriving. Only keep small, disjoint, forward writes in memory.
var tdReserved atomic.Int64

func (fh *WriteFileHandle) tdAbort(err error) (int,error) {
 if fh.tdFailed==nil { fh.tdFailed=err; fh.cancel() }
 return 0,fh.tdFailed
}

func (fh *WriteFileHandle) writeAt(p []byte, off int64) (int,error) {
 if fh.closed { return 0,ECLOSED }
 if fh.tdFailed!=nil { return 0,fh.tdFailed }
 if len(p)==0 { return fh.tdStream(p,fh.offset) }
 end:=off+int64(len(p))
 if off<fh.offset || end<off || (fh.tdExpected>0 && end>fh.tdExpected) { return fh.tdAbort(ESPIPE) }
 for start,block:=range fh.tdParts {
  if start<end && off<start+int64(len(block)) { return fh.tdAbort(ESPIPE) }
 }
 if off>fh.offset {
  size:=int64(len(p))
  if off-fh.offset>32<<20 || fh.tdBytes+size>16<<20 || len(fh.tdParts)>=4096 { return fh.tdAbort(ESPIPE) }
  if tdReserved.Add(size)>64<<20 { tdReserved.Add(-size); return fh.tdAbort(ESPIPE) }
  if fh.tdParts==nil { fh.tdParts=make(map[int64][]byte) }
  fh.tdParts[off]=bytes.Clone(p)
  fh.tdBytes+=size
  fh.writeCalled=true
  return len(p),nil
 }
 n,err:=fh.tdStream(p,off)
 if err!=nil { return fh.tdAbort(err) }
 if n!=len(p) { return fh.tdAbort(io.ErrShortWrite) }
 for {
  next:=fh.offset
  part,ok:=fh.tdParts[next]
  if !ok { break }
  written,err:=fh.tdStream(part,next)
  if err!=nil { return fh.tdAbort(err) }
  if written!=len(part) { return fh.tdAbort(io.ErrShortWrite) }
  delete(fh.tdParts,next)
  fh.tdBytes-=int64(len(part))
  tdReserved.Add(-int64(len(part)))
 }
 return n,nil
}
"""
CLOSE="""
 if fh.tdFailed!=nil { reason=fh.tdFailed }
 if reason==nil && (len(fh.tdParts)!=0 || (fh.tdExpected>0 && fh.offset!=fh.tdExpected)) {
  reason=io.ErrUnexpectedEOF
 }
 tdReserved.Add(-fh.tdBytes)
 fh.tdBytes=0
 fh.tdParts=nil
 if reason!=nil {
  fh.cancel()
  if !fh.opened {
   fh.closed=true
   fh.file.delWriter(fh)
   if fh.file.getObject()==nil { _=fh.file.Remove() }
   return reason
  }
 }
"""
TRUNCATE="""
 if fh.closed { return ECLOSED }
 if fh.tdFailed!=nil { return fh.tdFailed }
 if size<0 { return EINVAL }
 if size>0 && fh.offset==0 && !fh.writeCalled && fh.safeToTruncate() {
  // Explorer declares the final length before writing. Do not create
  // a sparse file or send zeroes. Require exactly this length on close.
  fh.tdExpected=size
  return nil
 }
 if size!=fh.offset || len(fh.tdParts)>0 || (fh.tdExpected>0 && size!=fh.tdExpected) {
  _,err:=fh.tdAbort(ESPIPE)
  return err
 }
 if size==0 { fh.truncated=true }
 return nil
"""
def patch(root):
    p=root/'vfs'/'write.go'
    if hashlib.sha256(p.read_bytes()).hexdigest()!='67eb087639816359752cca87ee45247210e6cedb96d00d39d3d664084f1ce005':
        raise ValueError('Unexpected upstream source')
    s=p.read_text(encoding='utf8').replace('import (','import (\n "bytes"\n "sync/atomic"',1)
    s=s.replace('type WriteFileHandle struct {','type WriteFileHandle struct {\n tdParts map[int64][]byte\n tdBytes,tdExpected int64\n tdFailed error',1)
    i=s.index('// Implementation of WriteAt')
    s=s[:i]+REORDER+s[i:].replace('func (fh *WriteFileHandle) writeAt(', 'func (fh *WriteFileHandle) tdStream(',1)
    i=s.index('fh.closed = true',s.index('func (fh *WriteFileHandle) closeWithError'))
    s=s[:i]+CLOSE+s[i:]
    i=s.index('if size != fh.offset',s.index('func (fh *WriteFileHandle) Truncate'))
    j=s.index('\n}',i)
    s=s[:i]+TRUNCATE+s[j:]
    p.chmod(stat.S_IWRITE|stat.S_IREAD)
    p.write_bytes(s.encode('utf8'))
    (root/'tdmain.go').write_bytes(ENTRY.encode('ascii'))
def build(output):
    env=dict(os.environ,GOWORK='off',GOTOOLCHAIN='local',CGO_ENABLED='0',GOOS='windows',GOARCH='amd64',GOSUMDB='sum.golang.org')
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)/'clone'
        info=json.loads(subprocess.check_output(['go','mod','download','-json',MODULE],cwd=tmp,env=env))
        if info['Sum']!=CHECKSUM:raise ValueError('Module integrity mismatch')
        shutil.copytree(info['Dir'],folder)
        patch(folder)
        subprocess.run(['gofmt','-w','vfs/write.go'],cwd=folder,env=env,check=True)
        subprocess.run(['go','build','-mod=readonly','-trimpath','-buildvcs=false','-tags','cmount','-ldflags','-s -w -X github.com/rclone/rclone/fs.Version=v1.76.1-teledisk.1','-o',str(output),'tdmain.go'],cwd=folder,env=env,check=True)
if __name__=='__main__':build(Path(sys.argv[1]).resolve())

