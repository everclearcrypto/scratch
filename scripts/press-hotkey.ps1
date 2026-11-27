# Presses Ctrl+Shift+Space at the OS level (like a real keyboard), for testing
# the global quick-capture hotkey.
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Keys {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
$CTRL = 0x11; $SHIFT = 0x10; $SPACE = 0x20; $UP = 0x2
[Keys]::keybd_event($CTRL, 0, 0, [UIntPtr]::Zero)
[Keys]::keybd_event($SHIFT, 0, 0, [UIntPtr]::Zero)
[Keys]::keybd_event($SPACE, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 60
[Keys]::keybd_event($SPACE, 0, $UP, [UIntPtr]::Zero)
[Keys]::keybd_event($SHIFT, 0, $UP, [UIntPtr]::Zero)
[Keys]::keybd_event($CTRL, 0, $UP, [UIntPtr]::Zero)
