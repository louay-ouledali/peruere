// What the setup file carries behind its program: every file of the app in one stream, cut into pieces, pressed with the compression that Windows brings.
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace Peruere {
  /// <summary>Something went wrong, in words for the person in front of it.</summary>
  sealed class Trouble : Exception {
    public readonly string Title;
    public Trouble(string title, string say, Exception from = null) : base(say, from) { Title = title; }
  }

  static class Squeeze {
    const uint LZMS = 5;
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool CreateCompressor(uint how, IntPtr memory, out IntPtr made);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool Compress(IntPtr with, byte[] from, IntPtr long1, byte[] to, IntPtr long2, out IntPtr made);
    [DllImport("cabinet.dll")] static extern bool CloseCompressor(IntPtr made);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool CreateDecompressor(uint how, IntPtr memory, out IntPtr made);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool Decompress(IntPtr with, byte[] from, IntPtr long1, byte[] to, IntPtr long2, out IntPtr made);
    [DllImport("cabinet.dll")] static extern bool CloseDecompressor(IntPtr made);

    public static byte[] Press(byte[] raw, int length) {
      IntPtr with, made; if (!CreateCompressor(LZMS, IntPtr.Zero, out with)) throw new IOException("Windows did not start its compression: " + Marshal.GetLastWin32Error());
      try {
        var to = new byte[length + 65536];
        if (!Compress(with, raw, (IntPtr)length, to, (IntPtr)to.Length, out made)) throw new IOException("Pressing failed: " + Marshal.GetLastWin32Error());
        Array.Resize(ref to, (int)made); return to;
      } finally { CloseCompressor(with); }
    }
    public static bool Open(byte[] pressed, int length, byte[] to, int raw) {
      IntPtr with, made; if (!CreateDecompressor(LZMS, IntPtr.Zero, out with)) return false;
      try { return Decompress(with, pressed, (IntPtr)length, to, (IntPtr)raw, out made) && (int)made == raw; } finally { CloseDecompressor(with); }
    }
  }

  sealed class Item { public string Path; public long Size; }
  sealed class Piece { public long At; public int Packed, Raw; public bool Plain; public byte[] Hash; }

  /// <summary>The program, the pieces, the list of them, and a last sheet of 64 bytes that says where the list is.</summary>
  sealed class Cargo {
    const string SIGN = "PERUCARG"; const int SHEET = 64;
    public string Version; public long Total, Program; public int Step;
    public readonly List<Item> Files = new List<Item>(); public readonly List<Piece> Pieces = new List<Piece>();
    string from;

    /// <summary>What this file carries. Null when it is only the program.</summary>
    public static Cargo Of(string file) {
      using (var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read)) {
        long end = End(f); var last = new byte[SHEET + 8]; if (end < last.Length) return null;
        f.Position = end - last.Length; Fill(f, last, last.Length);
        // A signature starts at a multiple of eight, so up to seven empty bytes may stand before it.
        int at = -1; for (int i = 8; i >= 0 && at < 0; i--) if (Encoding.ASCII.GetString(last, i, 8) == SIGN) at = i;
        if (at < 0) return null;
        var c = new Cargo { from = file, Program = BitConverter.ToInt64(last, at + 8) };
        long list = BitConverter.ToInt64(last, at + 16); int size = BitConverter.ToInt32(last, at + 24);
        if (list < 0 || size <= 0 || list + size > end) throw Damaged(null);
        var packed = new byte[size]; f.Position = list; Fill(f, packed, size);
        var hash = new byte[32]; Array.Copy(last, at + 32, hash, 0, 32);
        if (!Same(Hash(packed, size), hash)) throw Damaged(null);
        using (var r = new BinaryReader(new DeflateStream(new MemoryStream(packed), CompressionMode.Decompress), Encoding.UTF8)) {
          c.Version = r.ReadString(); c.Total = r.ReadInt64(); c.Step = r.ReadInt32();
          for (int n = r.ReadInt32(); n > 0; n--) c.Files.Add(new Item { Path = r.ReadString(), Size = r.ReadInt64() });
          for (int n = r.ReadInt32(); n > 0; n--) c.Pieces.Add(new Piece { At = r.ReadInt64(), Packed = r.ReadInt32(), Raw = r.ReadInt32(), Plain = r.ReadBoolean(), Hash = r.ReadBytes(32) });
        }
        return c;
      }
    }

    /// <summary>Puts program and files into one setup file. Every file under the folder goes in, in the order given.</summary>
    public static void Write(string program, string folder, List<string> paths, string version, string to, int step, int threads) {
      using (var o = new FileStream(to, FileMode.Create, FileAccess.Write)) {
        var bytes = File.ReadAllBytes(program); o.Write(bytes, 0, bytes.Length);
        var c = new Cargo { Version = version, Program = bytes.Length, Step = step };
        foreach (var p in paths) { long size = new FileInfo(Path.Combine(folder, p)).Length; c.Files.Add(new Item { Path = p, Size = size }); c.Total += size; }
        int count = (int)((c.Total + step - 1) / step), next = 0, turn = 0; var gate = new object(); Exception fault = null;
        var source = new Stream1(folder, c.Files);
        ThreadStart work = () => {
          try {
            var raw = new byte[step];
            while (true) {
              int i, n; lock (source) { i = next++; if (i >= count) return; n = source.Read(raw); }
              var pressed = Squeeze.Press(raw, n); bool plain = pressed.Length > n * 0.985; var use = plain ? raw : pressed; int size = plain ? n : pressed.Length;
              var hash = Hash(use, size);
              lock (gate) {
                while (turn != i && fault == null) Monitor.Wait(gate);
                if (fault != null) return;
                c.Pieces.Add(new Piece { At = o.Position, Packed = size, Raw = n, Plain = plain, Hash = hash }); o.Write(use, 0, size); turn++; Monitor.PulseAll(gate);
              }
            }
          } catch (Exception e) { lock (gate) { fault = fault ?? e; Monitor.PulseAll(gate); } }
        };
        var all = new List<Thread>(); for (int i = 0; i < threads; i++) { var t = new Thread(work) { IsBackground = true, Priority = ThreadPriority.BelowNormal }; t.Start(); all.Add(t); }
        foreach (var t in all) t.Join();
        source.Close(); if (fault != null) throw fault;
        var m = new MemoryStream();
        using (var w = new BinaryWriter(new DeflateStream(m, CompressionLevel.Optimal, true), Encoding.UTF8)) {
          w.Write(version); w.Write(c.Total); w.Write(step); w.Write(c.Files.Count); foreach (var f in c.Files) { w.Write(f.Path); w.Write(f.Size); }
          w.Write(c.Pieces.Count); foreach (var p in c.Pieces) { w.Write(p.At); w.Write(p.Packed); w.Write(p.Raw); w.Write(p.Plain); w.Write(p.Hash); }
        }
        var list = m.ToArray(); long at = o.Position; o.Write(list, 0, list.Length);
        var last = new byte[SHEET]; Encoding.ASCII.GetBytes(SIGN).CopyTo(last, 0); BitConverter.GetBytes(c.Program).CopyTo(last, 8); BitConverter.GetBytes(at).CopyTo(last, 16); BitConverter.GetBytes(list.Length).CopyTo(last, 24); Hash(list, list.Length).CopyTo(last, 32);
        o.Write(last, 0, SHEET);
      }
    }

    /// <summary>Writes all files into the folder. Several pieces are opened at once, but written one after the other, so the disk never fills gaps with nothing first.</summary>
    public void Unpack(string folder, ManualResetEvent goes, CancellationToken stop, Action<long, string> tell) {
      foreach (var f in Files) { var d = Path.GetDirectoryName(Path.Combine(folder, f.Path)); if (!Directory.Exists(d)) Directory.CreateDirectory(d); }
      int next = 0, turn = 0; var gate = new object(); Exception fault = null; var sink = new Sink(folder, Files); long done = 0;
      ThreadStart work = () => {
        try {
          using (var f = new FileStream(from, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16)) {
            byte[] packed = new byte[Step + 65536], raw = new byte[Step];
            while (true) {
              WaitHandle.WaitAny(new[] { goes, stop.WaitHandle }); stop.ThrowIfCancellationRequested();
              int i = Interlocked.Increment(ref next) - 1; if (i >= Pieces.Count) return;
              var p = Pieces[i]; f.Position = p.At; Fill(f, packed, p.Packed);
              if (!Same(Hash(packed, p.Packed), p.Hash)) throw Damaged(null);
              if (!p.Plain && !Squeeze.Open(packed, p.Packed, raw, p.Raw)) throw Damaged(null);
              lock (gate) {
                while (turn != i && fault == null) Monitor.Wait(gate);
                if (fault != null) return;
                sink.Write(p.Plain ? packed : raw, p.Raw); done += p.Raw; turn++; tell(done, sink.Name); Monitor.PulseAll(gate);
              }
            }
          }
        } catch (Exception e) { lock (gate) { fault = fault ?? e; Monitor.PulseAll(gate); } }
      };
      var all = new List<Thread>(); for (int i = Math.Max(1, Math.Min(4, Environment.ProcessorCount / 2)); i > 0; i--) { var t = new Thread(work) { IsBackground = true, Priority = ThreadPriority.BelowNormal }; t.Start(); all.Add(t); }
      foreach (var t in all) t.Join();
      sink.Close(); if (fault is OperationCanceledException) throw new OperationCanceledException(); if (fault != null) throw fault;
      sink.Rest();
    }

    public const string BROKEN = "Package damaged", DAMAGED = "The download may be incomplete. Get the setup file again, then start that one.";
    static Trouble Damaged(Exception e) { return new Trouble(BROKEN, DAMAGED, e); }
    /// <summary>Something stands behind the program, but not all of it: a setup that was loaded only in part.</summary>
    public static bool Cut(string file) {
      using (var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read)) {
        var head = new byte[4096]; int n = f.Read(head, 0, head.Length), pe = BitConverter.ToInt32(head, 0x3c), count = BitConverter.ToUInt16(head, pe + 6), at = pe + 24 + BitConverter.ToUInt16(head, pe + 20); long end = 0;
        for (int i = 0; i < count && at + i * 40 + 24 <= n; i++) end = Math.Max(end, (long)BitConverter.ToUInt32(head, at + i * 40 + 16) + BitConverter.ToUInt32(head, at + i * 40 + 20));
        return End(f) > end + 8;
      }
    }
    static byte[] Hash(byte[] of, int length) { using (var h = new SHA256CryptoServiceProvider()) return h.ComputeHash(of, 0, length); }
    static bool Same(byte[] a, byte[] b) { if (a.Length != b.Length) return false; for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false; return true; }
    static void Fill(Stream f, byte[] to, int n) { for (int at = 0; at < n;) { int got = f.Read(to, at, n - at); if (got <= 0) throw Damaged(null); at += got; } }
    /// <summary>Where the file ends without the signature that may be added to it later.</summary>
    static long End(FileStream f) {
      var head = new byte[4096]; f.Position = 0; int n = f.Read(head, 0, head.Length); if (n < 512 || head[0] != 'M' || head[1] != 'Z') return f.Length;
      int pe = BitConverter.ToInt32(head, 0x3c), option = pe + 24; if (pe <= 0 || option + 160 > n) return f.Length;
      int table = option + (BitConverter.ToUInt16(head, option) == 0x20b ? 112 : 96) + 4 * 8; long at = BitConverter.ToUInt32(head, table), size = BitConverter.ToUInt32(head, table + 4);
      return at > 0 && size > 0 && at + size <= f.Length ? at : f.Length;
    }

    sealed class Stream1 {
      readonly string folder; readonly List<Item> files; int at; FileStream now;
      public Stream1(string folder, List<Item> files) { this.folder = folder; this.files = files; }
      public int Read(byte[] to) {
        int n = 0;
        while (n < to.Length) {
          if (now == null) { if (at >= files.Count) break; now = new FileStream(Path.Combine(folder, files[at++].Path), FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16); }
          int got = now.Read(to, n, to.Length - n); if (got == 0) { now.Dispose(); now = null; } else n += got;
        }
        return n;
      }
      public void Close() { if (now != null) now.Dispose(); }
    }
    sealed class Sink {
      readonly string folder; readonly List<Item> files; int at; long left; FileStream now; public string Name = "";
      public Sink(string folder, List<Item> files) { this.folder = folder; this.files = files; }
      void Next() { var f = files[at++]; Name = f.Path; now = new FileStream(Path.Combine(folder, f.Path), FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16); left = f.Size; if (left == 0) Close(); }
      public void Write(byte[] from, int n) { int o = 0; while (n > 0) { while (now == null) Next(); int part = (int)Math.Min(left, n); now.Write(from, o, part); o += part; n -= part; left -= part; if (left == 0) Close(); } }
      /// <summary>Empty files at the end belong to no piece.</summary>
      public void Rest() { while (at < files.Count) Next(); }
      public void Close() { if (now != null) now.Dispose(); now = null; }
    }
  }
}
