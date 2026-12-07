using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Text;
class T {
  static readonly byte[] Magic = Encoding.ASCII.GetBytes("YDPETv1!");
  static void Main() {
    try {
      string self = Process.GetCurrentProcess().MainModule.FileName;
      Console.WriteLine("self=" + self + " len=" + new FileInfo(self).Length);
      using (var fs = new FileStream(self, FileMode.Open, FileAccess.Read, FileShare.Read)) {
        fs.Seek(-16, SeekOrigin.End);
        var head = new byte[16]; fs.Read(head, 0, 16);
        Console.WriteLine("tail=" + BitConverter.ToString(head));
        long size = BitConverter.ToInt64(head, 0);
        Console.WriteLine("size=" + size);
        using (var res = new FileStream(Path.Combine(Path.GetTempPath(),"tail_test.zip"), FileMode.Create)) {
          fs.Seek(fs.Length - 16 - size, SeekOrigin.Begin);
          var buf = new byte[1<<20]; long left = size;
          while (left > 0) { int n = fs.Read(buf, 0, (int)Math.Min(buf.Length, left)); if (n<=0) break; res.Write(buf,0,n); left -= n; }
        }
        var zi = new FileInfo(Path.Combine(Path.GetTempPath(),"tail_test.zip"));
        Console.WriteLine("copied=" + zi.Length);
        using (var z = ZipFile.OpenRead(zi.FullName)) Console.WriteLine("zip entries=" + z.Entries.Count);
      }
    } catch (Exception ex) { Console.WriteLine("EXC " + ex.GetType().Name + ": " + ex.Message); }
  }
}
