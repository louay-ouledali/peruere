// Moving in, moving to a newer version and moving out. No window here: the same steps run silently and in the tests.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using Microsoft.Win32;

namespace Peruere {
  /// <summary>Where things go. The tests put others in here, so they never touch the real ones.</summary>
  static class Places {
    public const string NAME = "Peruere", ID = "peruere", PROGRAM = "Peruere.exe", REMOVER = "Remove Peruere.exe", LIST = "installed.txt";
    static string At(Environment.SpecialFolder f) { return Environment.GetFolderPath(f, Environment.SpecialFolderOption.DoNotVerify); }
    public static string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Peruere";
    public static string Home = Path.Combine(At(Environment.SpecialFolder.LocalApplicationData), "Programs", NAME);
    public static string Menu = Path.Combine(At(Environment.SpecialFolder.Programs), NAME + ".lnk");
    public static string Desk = Path.Combine(At(Environment.SpecialFolder.DesktopDirectory), NAME + ".lnk");
    /// <summary>Chats, settings and models, and the window's own notes. Never touched, unless somebody says so when removing.</summary>
    public static string[] Data = { Path.Combine(At(Environment.SpecialFolder.LocalApplicationData), "peruere"), Path.Combine(At(Environment.SpecialFolder.ApplicationData), "Peruere") };
  }

  enum Spot { Free, Mine, Taken, Data, Full, Closed, Bad }

  /// <summary>Peruere is still open in the folder.</summary>
  sealed class StillOpen : Exception { }

  static class Setup {
    const long SPARE = 200L << 20;

    // ---- What is there already ----

    /// <summary>The folder and version of the Peruere that is installed. False when there is none.</summary>
    public static bool Found(out string folder, out string version) {
      folder = version = null;
      using (var k = Registry.CurrentUser.OpenSubKey(Places.Key)) if (k != null) folder = k.GetValue("InstallLocation") as string;
      if (string.IsNullOrEmpty(folder)) return false;
      try { folder = Path.GetFullPath(folder); } catch { return false; }
      // The computer may have gone off between the two steps in which the old one makes room for the new one.
      if (!Directory.Exists(folder) && IsOurs(folder + ".old")) { try { Directory.Move(folder + ".old", folder); } catch { return false; } }
      version = VersionIn(folder); return version != null;
    }
    static bool IsOurs(string folder) { return VersionIn(folder) != null; }
    /// <summary>The first line of the list. A folder without the list isn't ours.</summary>
    public static string VersionIn(string folder) {
      try { using (var r = new StreamReader(Path.Combine(folder, Places.LIST))) { var line = r.ReadLine(); return line != null && line.StartsWith(Places.NAME + " ") ? line.Substring(Places.NAME.Length + 1) : null; } } catch { return null; }
    }
    /// <summary>A folder that was chosen: a folder of our own goes in there, so nothing of ours ever lies between other things.</summary>
    public static string In(string chosen) {
      try { chosen = Path.GetFullPath(chosen); } catch { return chosen; }
      return string.Equals(Path.GetFileName(chosen.TrimEnd('\\')), Places.NAME, StringComparison.OrdinalIgnoreCase) ? chosen.TrimEnd('\\') : Path.Combine(chosen, Places.NAME);
    }
    public static long Free(string folder) { try { return new DriveInfo(Path.GetPathRoot(Path.GetFullPath(folder))).AvailableFreeSpace; } catch { return -1; } }

    /// <summary>Can Peruere live there? `longest` is the longest path that goes in.</summary>
    public static Spot Look(string folder, long need, int longest) {
      try {
        folder = Path.GetFullPath(folder); var root = Path.GetPathRoot(folder);
        if (root.Length != 3 || root[1] != ':' || folder.Length + longest + 6 > 247) return Spot.Bad;
        foreach (var d in Places.Data) if (Within(folder, d) || Within(d, folder)) return Spot.Data;
        var spot = Spot.Free;
        if (IsOurs(folder)) spot = Spot.Mine; else if (File.Exists(folder) || (Directory.Exists(folder) && Directory.EnumerateFileSystemEntries(folder).Any())) return Spot.Taken;
        var up = Path.GetDirectoryName(folder); while (up != null && !Directory.Exists(up)) up = Path.GetDirectoryName(up);
        if (up == null) return Spot.Bad;
        var probe = Path.Combine(up, ".peruere-" + Guid.NewGuid().ToString("N").Substring(0, 8)); Directory.CreateDirectory(probe); Directory.Delete(probe);
        return Free(folder) < need + SPARE ? Spot.Full : spot;
      } catch (UnauthorizedAccessException) { return Spot.Closed; } catch (Exception) { return Spot.Bad; }
    }
    static bool Within(string a, string b) { a = a.TrimEnd('\\') + "\\"; b = b.TrimEnd('\\') + "\\"; return a.StartsWith(b, StringComparison.OrdinalIgnoreCase); }

    // ---- Moving in ----

    /// <summary>
    /// Everything is put down beside the old version first, and only then do the two change places. So whatever goes wrong before that,
    /// also when somebody stops it or the computer goes off, the old one stands there as it was.
    /// </summary>
    public static void Install(Cargo cargo, string self, string folder, bool desk, ManualResetEvent goes, CancellationToken stop, Action<double, string> tell) {
      string fresh = folder + ".new", old = folder + ".old"; bool swapped = false;
      if (Directory.Exists(folder) && Programs.From(folder).Count > 0) throw new StillOpen();
      try {
        if (IsOurs(old)) { if (Directory.Exists(folder)) Clear(old, null); else Move(old, folder); }
        if (Directory.Exists(fresh)) { if (!IsOurs(fresh) && Directory.EnumerateFileSystemEntries(fresh).Any()) throw new Trouble("Folder in the way", "A folder called " + fresh + " is already there. Rename it, then try again."); Clear(fresh, null); }
        Directory.CreateDirectory(fresh);
        File.WriteAllLines(Path.Combine(fresh, Places.LIST), new[] { Places.NAME + " " + cargo.Version }.Concat(cargo.Files.Select(f => f.Path)).Concat(new[] { Places.REMOVER, Places.LIST }));
        cargo.Unpack(fresh, goes, stop, (done, name) => tell(0.97 * done / Math.Max(1, cargo.Total), name));
        Copy(self, cargo.Program, Path.Combine(fresh, Places.REMOVER));
        stop.ThrowIfCancellationRequested();
        if (Directory.Exists(folder)) {
          if (Programs.From(folder).Count > 0) throw new StillOpen();
          if (IsOurs(folder)) Move(folder, old); else Directory.Delete(folder);
        }
        try { Move(fresh, folder); } catch { if (Directory.Exists(old) && !Directory.Exists(folder)) Move(old, folder); throw; }
        swapped = true; tell(0.98, "");
        if (Directory.Exists(old)) Clear(old, folder);
        Register(cargo, folder, desk); tell(1, "");
      }
      catch (IOException e) { throw (e.HResult & 0xffff) == 112 || (e.HResult & 0xffff) == 39 ? new Trouble("Disk full", "Free some space, or select a folder on another disk. Nothing was changed.", e) : Held(e); }
      catch (UnauthorizedAccessException e) { throw Held(e); }
      finally { if (!swapped) try { if (IsOurs(fresh)) Clear(fresh, null); } catch { /* It is cleared away before the next try. */ } }
    }
    static Trouble Held(Exception e) { return new Trouble("A file is locked", "Another program holds it, often a virus scanner at work. Wait a moment, then try again.\n\n" + e.Message, e); }

    static void Register(Cargo cargo, string folder, bool desk) {
      string program = Path.Combine(folder, Places.PROGRAM), remover = Path.Combine(folder, Places.REMOVER);
      Links.Make(Places.Menu, program, Places.ID, "AI models on your own computer");
      if (desk) Links.Make(Places.Desk, program, Places.ID, "AI models on your own computer"); else Unlink(Places.Desk, folder);
      using (var k = Registry.CurrentUser.CreateSubKey(Places.Key)) {
        k.SetValue("DisplayName", Places.NAME); k.SetValue("DisplayVersion", cargo.Version); k.SetValue("Publisher", "Louay Ouledali"); k.SetValue("DisplayIcon", program + ",0"); k.SetValue("InstallLocation", folder);
        k.SetValue("UninstallString", "\"" + remover + "\""); k.SetValue("QuietUninstallString", "\"" + remover + "\" /S");
        k.SetValue("EstimatedSize", (int)Math.Min(int.MaxValue, cargo.Total / 1024), RegistryValueKind.DWord); k.SetValue("NoModify", 1, RegistryValueKind.DWord); k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
      }
      Links.Tell();
    }
    static void Copy(string from, long bytes, string to) {
      using (var a = new FileStream(from, FileMode.Open, FileAccess.Read, FileShare.Read)) using (var b = new FileStream(to, FileMode.Create)) {
        var buffer = new byte[1 << 16]; while (bytes > 0) { int n = a.Read(buffer, 0, (int)Math.Min(bytes, buffer.Length)); if (n == 0) break; b.Write(buffer, 0, n); bytes -= n; }
      }
    }

    // ---- Moving out ----

    /// <summary>Removes what was installed, and nothing else. Gives back whether something that isn't ours still lies in the folder.</summary>
    public static bool Remove(string folder, bool dataToo, Action<double, string> tell) {
      if (!IsOurs(folder)) throw new Trouble("Nothing to uninstall", "The list of installed files is missing in " + folder + ", so the folder is left as it is.");
      if (Programs.From(folder).Count > 0) throw new StillOpen();
      try {
        Unlink(Places.Menu, folder); Unlink(Places.Desk, folder);
        Clear(folder, null, tell);
        bool ours; using (var k = Registry.CurrentUser.OpenSubKey(Places.Key)) ours = k != null && Same(k.GetValue("InstallLocation") as string, folder);
        if (ours) Registry.CurrentUser.DeleteSubKeyTree(Places.Key, false);
        if (dataToo) foreach (var d in Places.Data) if (Directory.Exists(d)) Again(() => { Loose(d); Directory.Delete(d, true); });
        Links.Tell(); tell(1, ""); return Directory.Exists(folder);
      } catch (IOException e) { throw Held(e); } catch (UnauthorizedAccessException e) { throw Held(e); }
    }
    static bool Same(string a, string b) { return a != null && string.Equals(a.TrimEnd('\\'), b.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase); }
    /// <summary>Only a link that opens something in this folder is ours.</summary>
    static void Unlink(string link, string folder) { if (Within(Links.Of(link) + "\\", folder)) File.Delete(link); }
    /// <summary>A file that may only be read can't be deleted. Folders that are links to elsewhere are not entered.</summary>
    static void Loose(string folder) {
      foreach (var f in Directory.EnumerateFiles(folder)) if ((File.GetAttributes(f) & FileAttributes.ReadOnly) != 0) File.SetAttributes(f, FileAttributes.Normal);
      foreach (var d in Directory.EnumerateDirectories(folder)) if ((File.GetAttributes(d) & FileAttributes.ReparsePoint) == 0) Loose(d);
    }

    /// <summary>Deletes what stands in the list of the folder, then the folders that are empty after that. What somebody else put there moves to `rest`, or stays.</summary>
    static void Clear(string folder, string rest, Action<double, string> tell = null) {
      var list = Path.Combine(folder, Places.LIST); if (!File.Exists(list)) { if (!Directory.EnumerateFileSystemEntries(folder).Any()) Directory.Delete(folder); return; }
      var files = File.ReadAllLines(list).Skip(1).Where(Inside).Where(f => f != Places.LIST).ToList(); var folders = new HashSet<string>(StringComparer.OrdinalIgnoreCase); int n = 0;
      foreach (var f in files) {
        var path = Path.Combine(folder, f); Again(() => { if (File.Exists(path)) { File.SetAttributes(path, FileAttributes.Normal); File.Delete(path); } });
        for (var d = Path.GetDirectoryName(f); !string.IsNullOrEmpty(d); d = Path.GetDirectoryName(d)) folders.Add(d);
        if (tell != null) tell(0.95 * ++n / files.Count, f);
      }
      foreach (var d in folders.OrderByDescending(d => d.Length)) { var path = Path.Combine(folder, d); if (Directory.Exists(path) && !Directory.EnumerateFileSystemEntries(path).Any()) Again(() => Directory.Delete(path)); }
      // The list goes last: as long as it is there, a second try knows what is left to do.
      File.Delete(list);
      if (rest != null) foreach (var path in Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories).ToList()) {
        var to = Path.Combine(rest, path.Substring(folder.Length + 1)); if (File.Exists(to)) continue;
        Directory.CreateDirectory(Path.GetDirectoryName(to)); File.Move(path, to);
      }
      foreach (var d in Directory.EnumerateDirectories(folder, "*", SearchOption.AllDirectories).OrderByDescending(d => d.Length).ToList()) if (rest != null && !Directory.EnumerateFileSystemEntries(d).Any()) Directory.Delete(d);
      if (!Directory.EnumerateFileSystemEntries(folder).Any()) Again(() => Directory.Delete(folder));
    }
    /// <summary>The list lies on the disk, where anybody could write into it: no path may lead out of the folder.</summary>
    static bool Inside(string path) { return path.Length > 0 && !Path.IsPathRooted(path) && path.IndexOf(':') < 0 && !path.Split('\\', '/').Contains(".."); }

    static void Move(string from, string to) { Again(() => Directory.Move(from, to)); }
    /// <summary>A virus scanner often holds a new file for a moment.</summary>
    static void Again(Action what) { for (int i = 0; ; i++) try { what(); return; } catch (Exception e) { if (i >= 24 || !(e is IOException || e is UnauthorizedAccessException) || e is DirectoryNotFoundException) throw; Thread.Sleep(250); } }

    public static long Size(string folder) {
      long all = 0; try { foreach (var f in new DirectoryInfo(folder).EnumerateFiles()) all += f.Length; foreach (var d in new DirectoryInfo(folder).EnumerateDirectories()) if ((d.Attributes & FileAttributes.ReparsePoint) == 0) all += Size(d.FullName); } catch { /* What can't be read isn't counted. */ }
      return all;
    }
    /// <summary>Asks the open Peruere to close. It does so at once, or asks when it is at work.</summary>
    public static void Leave(string folder) { try { using (Process.Start(new ProcessStartInfo(Path.Combine(folder, Places.PROGRAM), "--leave") { UseShellExecute = false })) { } } catch { /* Then the person closes it. */ } }
    /// <summary>Opens the app the way a click on its icon would, never with more rights than the person has.</summary>
    public static void Open(string folder) { using (Process.Start(new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), "\"" + Path.Combine(folder, Places.PROGRAM) + "\"") { UseShellExecute = false })) { } }
  }
}
