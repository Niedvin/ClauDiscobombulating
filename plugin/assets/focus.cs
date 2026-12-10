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
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr[] info, int size, IntPtr got);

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

  static IntPtr HostWindow() {
    IntPtr owner = GetAncestor(GetConsoleWindow(), 3);
    var kind = new StringBuilder(256);
    GetClassNameW(owner, kind, 256);
    // ConPTY's stand-in window counts as visible too - 2026-12-10
    return IsWindowVisible(owner) && kind.ToString() != "PseudoConsoleWindow" ? owner : IntPtr.Zero;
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

  [MTAThread]
  static void Main(string[] args) {
    Match link = Regex.Match(args.Length > 0 ? args[0] : "", @"^claudiscobombulating:/*focus/(\d{1,9})/(\d{1,19})/?$");
    if (!link.Success) return;
    Process claude = Find(int.Parse(link.Groups[1].Value));
    // Windows reuses pids: the start time tells it is the same process - 2026-12-10
    if (claude == null || claude.StartTime.ToFileTimeUtc().ToString() != link.Groups[2].Value) return;
    IntPtr window = IntPtr.Zero;
    if (AttachConsole((uint)claude.Id)) {
      window = TerminalTab();
      if (window == IntPtr.Zero) window = HostWindow();
    }
    if (window == IntPtr.Zero) window = ParentWindow(claude);
    if (window == IntPtr.Zero) return;
    if (IsIconic(window)) ShowWindow(window, 9);
    // Windows gives the foreground only to the process of the last input - 2026-12-10
    mouse_event(1, 0, 0, 0, UIntPtr.Zero);
    SetForegroundWindow(window);
  }
}
