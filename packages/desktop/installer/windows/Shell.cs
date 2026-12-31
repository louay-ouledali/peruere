// What Windows itself has to be asked for: links in the start menu, the window that chooses a folder, which program runs from where.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

namespace Peruere {
  static class Links {
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
    interface IShellLinkW {
      void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int max, IntPtr data, uint flags); void GetIDList(out IntPtr list); void SetIDList(IntPtr list);
      void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder name, int max); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string name);
      void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder dir, int max); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string dir);
      void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int max); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
      void GetHotkey(out short key); void SetHotkey(short key); void GetShowCmd(out int show); void SetShowCmd(int show);
      void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int max, out int icon); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int icon);
      void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved); void Resolve(IntPtr window, uint flags); void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
    }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("0000010b-0000-0000-C000-000000000046")]
    interface IPersistFile { void GetClassID(out Guid id); [PreserveSig] int IsDirty(); void Load([MarshalAs(UnmanagedType.LPWStr)] string file, uint mode); void Save([MarshalAs(UnmanagedType.LPWStr)] string file, [MarshalAs(UnmanagedType.Bool)] bool remember); void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string file); void GetCurFile(out IntPtr file); }
    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct Key { public Guid Of; public uint Id; }
    [StructLayout(LayoutKind.Sequential)] struct Value { public ushort Kind; public ushort A, B, C; public IntPtr Text; public IntPtr More; }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
    interface IPropertyStore { void GetCount(out uint count); void GetAt(uint i, out Key key); void GetValue(ref Key key, out Value value); void SetValue(ref Key key, ref Value value); void Commit(); }
    [DllImport("shell32.dll")] static extern void SHChangeNotify(int what, uint flags, IntPtr a, IntPtr b);

    /// <summary>The id is the one the app gives itself. With it Windows knows whose messages and whose icon in the taskbar they are.</summary>
    public static void Make(string link, string program, string id, string says) {
      Directory.CreateDirectory(Path.GetDirectoryName(link));
      var l = (IShellLinkW)new ShellLink(); l.SetPath(program); l.SetWorkingDirectory(Path.GetDirectoryName(program)); l.SetIconLocation(program, 0); l.SetDescription(says);
      var key = new Key { Of = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), Id = 5 }; var value = new Value { Kind = 31, Text = Marshal.StringToCoTaskMemUni(id) };
      try { var store = (IPropertyStore)l; store.SetValue(ref key, ref value); store.Commit(); } finally { Marshal.FreeCoTaskMem(value.Text); }
      ((IPersistFile)l).Save(link, true); Marshal.FinalReleaseComObject(l);
    }
    /// <summary>Which program a link opens. Empty when there is none.</summary>
    public static string Of(string link) {
      if (!File.Exists(link)) return "";
      try { var l = (IShellLinkW)new ShellLink(); ((IPersistFile)l).Load(link, 0); var to = new StringBuilder(1024); l.GetPath(to, to.Capacity, IntPtr.Zero, 4); Marshal.FinalReleaseComObject(l); return to.ToString(); } catch { return ""; }
    }
    public static void Tell() { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); }
  }

  static class Folders {
    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialog { }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE")]
    interface IShellItem { void BindToHandler(IntPtr a, ref Guid b, ref Guid c, out IntPtr d); void GetParent(out IShellItem parent); void GetDisplayName(uint kind, out IntPtr name); void GetAttributes(uint mask, out uint got); void Compare(IShellItem with, uint hint, out int order); }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("42F85136-DB7E-439C-85F1-E4075D135FC8")]
    interface IFileDialog {
      [PreserveSig] int Show(IntPtr owner); void SetFileTypes(uint n, IntPtr types); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i); void Advise(IntPtr events, out uint cookie); void Unadvise(uint cookie);
      void SetOptions(uint options); void GetOptions(out uint options); void SetDefaultFolder(IShellItem item); void SetFolder(IShellItem item); void GetFolder(out IShellItem item); void GetCurrentSelection(out IShellItem item);
      void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name); void GetFileName(out IntPtr name); void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title); void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text); void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string text); void GetResult(out IShellItem item);
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = true)] static extern int SHCreateItemFromParsingName(string path, IntPtr context, ref Guid id, out IShellItem item);

    /// <summary>The folder that was chosen, or null.</summary>
    public static string Choose(IntPtr owner, string title, string at) {
      IShellItem item; var d = Made(title, at);
      if (d.Show(owner) != 0) return null;
      d.GetResult(out item); return Name(item);
    }
    /// <summary>Everything of it but showing it, for the tests.</summary>
    public static void Ready() { var windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows); IShellItem at; Made("Where?", windows).GetFolder(out at); if (!string.Equals(Name(at), windows, StringComparison.OrdinalIgnoreCase)) throw new Exception("The window for folders starts in " + Name(at)); }
    static string Name(IShellItem item) { IntPtr name; item.GetDisplayName(0x80058000, out name); try { return Marshal.PtrToStringUni(name); } finally { Marshal.FreeCoTaskMem(name); } }
    static IFileDialog Made(string title, string at) {
      var d = (IFileDialog)new FileOpenDialog(); uint options; d.GetOptions(out options); d.SetOptions(options | 0x20 | 0x40 | 0x800); d.SetTitle(title); d.SetOkButtonLabel("Select");
      while (at != null && !Directory.Exists(at)) at = Path.GetDirectoryName(at);
      var id = new Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"); IShellItem item;
      if (at != null && SHCreateItemFromParsingName(at, IntPtr.Zero, ref id, out item) == 0) d.SetFolder(item);
      return d;
    }
  }

  static class Programs {
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint rights, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool QueryFullProcessImageName(IntPtr h, uint kind, StringBuilder name, ref int size);

    static string PathOf(int pid) {
      var h = OpenProcess(0x1000, false, pid); if (h == IntPtr.Zero) return "";
      try { var s = new StringBuilder(2048); int n = s.Capacity; return QueryFullProcessImageName(h, 0, s, ref n) ? s.ToString() : ""; } finally { CloseHandle(h); }
    }
    /// <summary>The programs that run out of this folder, without this one.</summary>
    public static List<int> From(string folder) {
      var list = new List<int>(); string start = folder.TrimEnd('\\') + "\\"; int me = Process.GetCurrentProcess().Id;
      foreach (var p in Process.GetProcesses()) using (p) if (p.Id != me && PathOf(p.Id).StartsWith(start, StringComparison.OrdinalIgnoreCase)) list.Add(p.Id);
      return list;
    }
    /// <summary>Ends them with everything they started.</summary>
    public static void End(string folder) {
      foreach (int pid in From(folder)) {
        var tool = Path.Combine(Environment.SystemDirectory, "taskkill.exe");
        using (var p = Process.Start(new ProcessStartInfo(tool, "/F /T /PID " + pid) { UseShellExecute = false, CreateNoWindow = true })) p.WaitForExit(10000);
      }
    }
  }
}
