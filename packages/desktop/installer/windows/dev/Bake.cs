// Two small jobs while the setup file is made.
//   Bake.exe letters <to.g.resources> <font files...>                          the letters, the way WPF looks for them
//   Bake.exe wrap <program> <folder with the app> <version> <setup file>       the program and the app in one file
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Resources;

namespace Peruere {
  static class Bake {
    static int Main(string[] a) {
      if (a.Length > 2 && a[0] == "letters") { using (var w = new ResourceWriter(a[1])) foreach (var f in a.Skip(2)) w.AddResource("fonts/" + Path.GetFileName(f).ToLowerInvariant(), new MemoryStream(File.ReadAllBytes(f)), false); return 0; }
      if (a.Length == 5 && a[0] == "wrap") {
        var root = Path.GetFullPath(a[2]).TrimEnd('\\') + "\\"; var files = Directory.GetFiles(root, "*", SearchOption.AllDirectories).Select(f => f.Substring(root.Length));
        // Files of one kind stand beside each other, which makes the setup smaller. The small parts come last, one after the other.
        var order = files.OrderBy(f => f.StartsWith("resources\\bundled\\", StringComparison.OrdinalIgnoreCase) ? 2 : f.StartsWith("resources\\", StringComparison.OrdinalIgnoreCase) ? 1 : 0).ThenBy(f => f.StartsWith("resources\\bundled\\", StringComparison.OrdinalIgnoreCase) ? "" : Path.GetExtension(f).ToLowerInvariant(), StringComparer.Ordinal).ThenBy(f => f, StringComparer.Ordinal).ToList();
        Cargo.Write(a[1], root, order, a[3], a[4], 32 << 20, Math.Max(1, Math.Min(4, Environment.ProcessorCount / 3))); return 0;
      }
      Console.Error.WriteLine("letters <to> <fonts...>   or   wrap <program> <folder> <version> <setup file>"); return 2;
    }
  }
}
