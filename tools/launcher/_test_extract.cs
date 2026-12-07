using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
class T {
  static void Main() {
    string dir = Environment.ExpandEnvironmentVariables(@"%LOCALAPPDATA%\YunduoPet\test");
    Directory.CreateDirectory(dir);
    var asm = Assembly.GetExecutingAssembly();
    using (var res = asm.GetManifestResourceStream("payload.zip")) {
      if (res == null) { Console.WriteLine("NO RESOURCE"); return; }
      Console.WriteLine("resource bytes " + res.Length);
      string tmp = Path.Combine(Path.GetTempPath(), "payload_test.zip");
      using (var fs = File.Create(tmp)) res.CopyTo(fs);
      Console.WriteLine("copied " + new FileInfo(tmp).Length);
      ZipFile.ExtractToDirectory(tmp, dir);
      Console.WriteLine("extracted, files=" + Directory.GetFiles(dir, "*", SearchOption.AllDirectories).Length);
    }
  }
}
