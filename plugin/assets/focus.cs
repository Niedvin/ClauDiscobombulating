using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;

static class Focus {
  [DllImport("kernel32.dll")] static extern bool AttachConsole(uint pid);
  [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern uint GetConsoleTitleW(StringBuilder text, uint size);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool SetConsoleTitleW(string text);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint kind);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
  [DllImport("user32.dll")] static extern bool EnumWindows(WindowSeen seen, IntPtr extra);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowExW(uint look, string kind, string text, uint style, int x, int y, int width, int height, IntPtr parent, IntPtr menu, IntPtr module, IntPtr extra);
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr[] info, int size, IntPtr got);

  [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr window);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out Spot spot);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Spot spot);
  [DllImport("user32.dll")] static extern bool PeekMessageW(out Message message, IntPtr window, uint from, uint to, uint remove);
  [DllImport("user32.dll")] static extern IntPtr DispatchMessageW(ref Message message);

  [StructLayout(LayoutKind.Sequential)] struct Spot { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct Message { public IntPtr Window; public uint Kind; public IntPtr A, B; public uint Time; public Spot At; public uint Extra; }
  delegate bool WindowSeen(IntPtr window, IntPtr extra);

  const string Mark = "⁣⁣⁣";

  static Process Find(int pid) {
    try { return Process.GetProcessById(pid); } catch { return null; }
  }

  static int ParentOf(Process process) {
    var info = new IntPtr[6];
    try { return NtQueryInformationProcess(process.Handle, 0, info, IntPtr.Size * 6, IntPtr.Zero) == 0 ? info[5].ToInt32() : 0; } catch { return 0; }
  }

  static string Title() {
    var text = new StringBuilder(4096);
    GetConsoleTitleW(text, 4096);
    return text.ToString();
  }

  static string ClassOf(IntPtr window) {
    var kind = new StringBuilder(256);
    GetClassNameW(window, kind, 256);
    return kind.ToString();
  }

  static IntPtr HostWindow() {
    IntPtr owner = GetAncestor(GetConsoleWindow(), 3);
    // ConPTY's stand-in window counts as visible too - 2026-12-10
    return IsWindowVisible(owner) && ClassOf(owner) != "PseudoConsoleWindow" ? owner : IntPtr.Zero;
  }

  static IntPtr AppWindow() {
    IntPtr found = IntPtr.Zero;
    EnumWindows((window, extra) => {
      if (!IsWindowVisible(window) || ClassOf(window) != "Chrome_WidgetWin_1" || GetAncestor(window, 3) != window) return true;
      uint pid;
      GetWindowThreadProcessId(window, out pid);
      Process owner = Find((int)pid);
      if (owner == null || !owner.ProcessName.Equals("claude", StringComparison.OrdinalIgnoreCase) || owner.MainWindowHandle != window) return true;
      found = window;
      return false;
    }, IntPtr.Zero);
    return found;
  }

  static bool Raise(IntPtr window) {
    if (IsIconic(window)) ShowWindow(window, 9);
    SetForegroundWindow(window);
    for (int i = 0; i < 5; i++) {
      if (GetForegroundWindow() == window) return true;
      Thread.Sleep(20);
    }
    return false;
  }

  static void Pump(int ms) {
    for (Stopwatch clock = Stopwatch.StartNew(); clock.ElapsedMilliseconds < ms; Thread.Sleep(5)) {
      Message message;
      while (PeekMessageW(out message, IntPtr.Zero, 0, 0, 1)) DispatchMessageW(ref message);
    }
  }

  // while the toast's own shell window is in front Windows refuses every SetForegroundWindow: a press on a window of this process ends that - 2026-12-31
  static IntPtr Claim() {
    IntPtr own = CreateWindowExW(0x88, "Static", "", 0x90000100, 0, 0, 4, 4, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
    Pump(30);
    if (Raise(own)) return own;
    Spot before, corner = new Spot { X = 1, Y = 1 };
    GetCursorPos(out before);
    SetCursorPos(corner.X, corner.Y);
    if (WindowFromPoint(corner) == own) {
      mouse_event(2, 0, 0, 0, UIntPtr.Zero);
      mouse_event(4, 0, 0, 0, UIntPtr.Zero);
      Pump(60);
    }
    SetCursorPos(before.X, before.Y);
    return own;
  }

  static void Hold(Func<IntPtr> find, int forMs) {
    int steady = 0;
    for (Stopwatch clock = Stopwatch.StartNew(); clock.ElapsedMilliseconds < forMs && steady < 6; Thread.Sleep(100)) {
      IntPtr window = find();
      if (window == IntPtr.Zero) continue;
      if (GetForegroundWindow() == window) { steady++; continue; }
      steady = 0;
      if (Raise(window)) continue;
      IntPtr own = Claim();
      Raise(window);
      DestroyWindow(own);
    }
  }

  // only the console knows its tab: an invisible mark in the title finds it - 2026-12-10
  static IntPtr TerminalTab() {
    var isTerminal = new PropertyCondition(AutomationElement.ClassNameProperty, "CASCADIA_HOSTING_WINDOW_CLASS");
    var isTab = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.TabItem);
    try {
      for (int i = 0; i < 8; i++) {
        AutomationElementCollection terminals = AutomationElement.RootElement.FindAll(TreeScope.Children, isTerminal);
        if (terminals.Count == 0) return IntPtr.Zero;
        SetConsoleTitleW(Title().Replace(Mark, "") + Mark);
        Thread.Sleep(120);
        foreach (AutomationElement terminal in terminals)
          foreach (AutomationElement tab in terminal.FindAll(TreeScope.Descendants, isTab)) {
            if (tab.Current.Name.IndexOf(Mark, StringComparison.Ordinal) < 0) continue;
            ((SelectionItemPattern)tab.GetCurrentPattern(SelectionItemPattern.Pattern)).Select();
            return new IntPtr(terminal.Current.NativeWindowHandle);
          }
      }
    } catch (ElementNotAvailableException) {
    } catch (InvalidOperationException) {
    } finally {
      string title = Title();
      if (title.IndexOf(Mark, StringComparison.Ordinal) >= 0) SetConsoleTitleW(title.Replace(Mark, ""));
    }
    return IntPtr.Zero;
  }

  static IntPtr ParentWindow(Process process) {
    while ((process = Find(ParentOf(process))) != null && process.ProcessName != "explorer")
      if (process.MainWindowHandle != IntPtr.Zero) return process.MainWindowHandle;
    return IntPtr.Zero;
  }

  static IntPtr ConsoleWindow(Process claude) {
    IntPtr window = IntPtr.Zero;
    if (AttachConsole((uint)claude.Id)) {
      window = TerminalTab();
      if (window == IntPtr.Zero) window = HostWindow();
    }
    return window == IntPtr.Zero ? ParentWindow(claude) : window;
  }

  [MTAThread]
  static void Main(string[] args) {
    string link = args.Length > 0 ? args[0] : "";
    Match session = Regex.Match(link, @"^claudiscobombulating:/*session/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/?$");
    Match console = Regex.Match(link, @"^claudiscobombulating:/*focus/(\d{1,9})/(\d{1,19})/?$");
    if (!session.Success && !console.Success) return;
    IntPtr own = Claim(), window = IntPtr.Zero;
    if (session.Success) {
      window = AppWindow();
      if (window != IntPtr.Zero) Raise(window);
      AllowSetForegroundWindow(-1);
      // the app opens the session but may not raise itself: Windows only flashes its taskbar button - 2026-12-31
      Process.Start(new ProcessStartInfo("claude://resume?session=" + session.Groups[1].Value) { UseShellExecute = true });
      DestroyWindow(own);
      Hold(AppWindow, 4000);
      return;
    }
    Process claude = Find(int.Parse(console.Groups[1].Value));
    // Windows reuses pids: the start time tells it is the same process - 2026-12-10
    if (claude != null && claude.StartTime.ToFileTimeUtc().ToString() == console.Groups[2].Value) window = ConsoleWindow(claude);
    if (window != IntPtr.Zero) Raise(window);
    DestroyWindow(own);
    if (window != IntPtr.Zero) Hold(() => window, 1500);
  }
}
