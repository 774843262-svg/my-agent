// Reads PDF text, and reads or operates the windows of other apps through the accessibility interface.
// Every call is one short run: arguments in, JSON or text out.
import AppKit
import ApplicationServices
import PDFKit

struct Failure: Error { let text: String }

func value(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
  var result: CFTypeRef?
  return AXUIElementCopyAttributeValue(element, name as CFString, &result) == .success ? result : nil
}
func string(_ element: AXUIElement, _ name: String) -> String {
  guard let found = value(element, name) else { return "" }
  if let text = found as? String { return text }
  if let number = found as? NSNumber { return number.stringValue }
  return ""
}
func children(_ element: AXUIElement) -> [AXUIElement] { value(element, kAXChildrenAttribute) as? [AXUIElement] ?? [] }
func role(_ element: AXUIElement) -> String {
  let subrole = string(element, kAXSubroleAttribute)
  return subrole == "AXSecureTextField" ? subrole : string(element, kAXRoleAttribute)
}
func label(_ element: AXUIElement) -> String {
  for name in [kAXTitleAttribute, kAXDescriptionAttribute, kAXPlaceholderValueAttribute, kAXHelpAttribute] {
    let text = string(element, name)
    if !text.isEmpty { return String(text.prefix(200)) }
  }
  return ""
}
func frame(_ element: AXUIElement) -> CGRect? {
  var origin = CGPoint.zero, size = CGSize.zero
  guard let p = value(element, kAXPositionAttribute), let s = value(element, kAXSizeAttribute),
        AXValueGetValue(p as! AXValue, .cgPoint, &origin), AXValueGetValue(s as! AXValue, .cgSize, &size) else { return nil }
  return CGRect(origin: origin, size: size)
}

func find(_ name: String) throws -> NSRunningApplication {
  let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }
  guard let app = apps.first(where: { $0.bundleIdentifier == name || $0.localizedName == name })
    ?? apps.first(where: { $0.localizedName?.lowercased() == name.lowercased() }) else { throw Failure(text: "not running") }
  return app
}
func window(_ app: NSRunningApplication) throws -> AXUIElement {
  let root = AXUIElementCreateApplication(app.processIdentifier)
  AXUIElementSetMessagingTimeout(root, 3)
  // Browsers and Electron apps build their tree only when asked.
  AXUIElementSetAttributeValue(root, "AXManualAccessibility" as CFString, kCFBooleanTrue)
  AXUIElementSetAttributeValue(root, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
  for name in [kAXFocusedWindowAttribute, kAXMainWindowAttribute] {
    if let found = value(root, name) { return found as! AXUIElement }
  }
  guard let first = (value(root, kAXWindowsAttribute) as? [AXUIElement])?.first else { throw Failure(text: "no window") }
  return first
}
func trusted(prompt: Bool) throws {
  if !AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: prompt] as CFDictionary) { throw Failure(text: "not trusted") }
}
func resolve(_ app: NSRunningApplication, _ ref: String, _ expected: String) throws -> AXUIElement {
  var element = try window(app)
  for part in ref.split(separator: ".").dropFirst() {
    let list = children(element)
    guard let index = Int(part), list.indices.contains(index) else { throw Failure(text: "changed") }
    element = list[index]
  }
  if role(element) + "|" + label(element) != expected { throw Failure(text: "changed") }
  return element
}
func focusedSecure(_ app: NSRunningApplication) -> Bool {
  let root = AXUIElementCreateApplication(app.processIdentifier)
  guard let focused = value(root, kAXFocusedUIElementAttribute) else { return false }
  return role(focused as! AXUIElement) == "AXSecureTextField"
}
func bringForward(_ app: NSRunningApplication) {
  app.activate()
  for _ in 0..<20 where !app.isActive { usleep(50_000) }
}

let quiet: Set<String> = ["AXGroup", "AXSplitGroup", "AXScrollArea", "AXUnknown", "AXLayoutArea", "AXLayoutItem", "AXSplitter", "AXScrollBar", "AXImage", "AXCell", "AXRow", "AXColumn", "AXWebArea"]

func read(_ name: String) throws -> [String: Any] {
  let app = try find(name)
  var top = try window(app)
  if children(top).count < 2 { usleep(600_000); top = try window(app) }
  var items: [[String: Any]] = []
  var visited = 0
  let limit = Date().addingTimeInterval(12)
  func visit(_ element: AXUIElement, _ ref: String, _ depth: Int) {
    visited += 1
    if items.count >= 500 || visited > 6000 || depth > 60 || Date() > limit { return }
    let kind = role(element), name = label(element)
    var text = kind == "AXSecureTextField" ? "(hidden)" : string(element, kAXValueAttribute)
    if text.count > 1500 { text = String(text.prefix(1500)) + "…" }
    if ref == "0" || !quiet.contains(kind) || !name.isEmpty || !text.isEmpty {
      var item: [String: Any] = ["ref": ref, "role": kind, "label": name]
      if !text.isEmpty { item["value"] = text }
      if let enabled = value(element, kAXEnabledAttribute) as? Bool, !enabled { item["disabled"] = true }
      if let on = value(element, kAXFocusedAttribute) as? Bool, on { item["focused"] = true }
      items.append(item)
    }
    // Rows that are scrolled away would only fill the reply.
    let list = (value(element, kAXVisibleRowsAttribute) as? [AXUIElement]).map { rows in children(element).enumerated().filter { rows.contains($0.element) } } ?? Array(children(element).enumerated())
    for (index, child) in list { visit(child, ref + "." + String(index), depth + 1) }
  }
  visit(top, "0", 0)
  return ["app": app.localizedName ?? name, "title": string(top, kAXTitleAttribute), "items": items, "more": items.count >= 500 || visited > 6000 || Date() > limit]
}

let codes: [String: CGKeyCode] = [
  "return": 36, "enter": 36, "tab": 48, "space": 49, "delete": 51, "backspace": 51, "escape": 53, "esc": 53, "left": 123, "right": 124, "down": 125, "up": 126,
  "home": 115, "end": 119, "pageup": 116, "pagedown": 121, "a": 0, "b": 11, "c": 8, "d": 2, "e": 14, "f": 3, "g": 5, "h": 4, "i": 34, "j": 38, "k": 40, "l": 37, "m": 46,
  "n": 45, "o": 31, "p": 35, "q": 12, "r": 15, "s": 1, "t": 17, "u": 32, "v": 9, "w": 13, "x": 7, "y": 16, "z": 6,
  "0": 29, "1": 18, "2": 19, "3": 20, "4": 21, "5": 23, "6": 22, "7": 26, "8": 28, "9": 25, ",": 43, ".": 47, "/": 44, "-": 27, "=": 24, "[": 33, "]": 30,
]
let flags: [String: CGEventFlags] = ["cmd": .maskCommand, "command": .maskCommand, "shift": .maskShift, "alt": .maskAlternate, "option": .maskAlternate, "ctrl": .maskControl, "control": .maskControl]

func act(_ input: [String: String]) throws {
  let app = try find(input["app"] ?? "")
  let pid = app.processIdentifier
  let source = CGEventSource(stateID: .privateState)
  switch input["action"] {
  case "click":
    let element = try resolve(app, input["ref"] ?? "", input["expected"] ?? "")
    bringForward(app)
    if AXUIElementPerformAction(element, kAXPressAction as CFString) == .success { return }
    guard let box = frame(element), box.width > 0, box.height > 0 else { throw Failure(text: "cannot click") }
    let point = CGPoint(x: box.midX, y: box.midY)
    // Another window may cover the element, and a click there would reach the wrong app.
    var hit: AXUIElement?
    var owner: pid_t = 0
    guard AXUIElementCopyElementAtPosition(AXUIElementCreateSystemWide(), Float(point.x), Float(point.y), &hit) == .success, let hit,
          AXUIElementGetPid(hit, &owner) == .success, owner == pid else { throw Failure(text: "covered") }
    for type in [CGEventType.leftMouseDown, .leftMouseUp] {
      CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: .left)?.post(tap: .cghidEventTap)
      usleep(40_000)
    }
  case "set_text":
    let element = try resolve(app, input["ref"] ?? "", input["expected"] ?? "")
    if role(element) == "AXSecureTextField" { throw Failure(text: "password") }
    AXUIElementSetAttributeValue(element, kAXFocusedAttribute as CFString, kCFBooleanTrue)
    if AXUIElementSetAttributeValue(element, kAXValueAttribute as CFString, (input["text"] ?? "") as CFString) != .success { throw Failure(text: "cannot set") }
  case "type":
    if focusedSecure(app) { throw Failure(text: "password") }
    bringForward(app)
    let units = Array((input["text"] ?? "").utf16)
    for start in stride(from: 0, to: units.count, by: 16) {
      let part = Array(units[start..<min(start + 16, units.count)])
      for down in [true, false] {
        let event = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down)
        event?.keyboardSetUnicodeString(stringLength: part.count, unicodeString: part)
        event?.postToPid(pid)
      }
      usleep(15_000)
    }
  case "key":
    var parts = (input["key"] ?? "").lowercased().split(separator: "+").map(String.init)
    guard let last = parts.popLast(), let code = codes[last] else { throw Failure(text: "unknown key") }
    var mask: CGEventFlags = []
    for part in parts {
      guard let flag = flags[part] else { throw Failure(text: "unknown key") }
      mask.insert(flag)
    }
    if focusedSecure(app) && mask.isEmpty && last.count == 1 { throw Failure(text: "password") }
    bringForward(app)
    for down in [true, false] {
      let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down)
      event?.flags = mask
      // Sent to this app only, so system-wide shortcuts do not fire.
      event?.postToPid(pid)
      usleep(30_000)
    }
  case "scroll":
    let box = frame(try window(app)) ?? .zero
    let event = CGEvent(scrollWheelEvent2Source: source, units: .line, wheelCount: 1, wheel1: input["text"] == "up" ? 12 : -12, wheel2: 0, wheel3: 0)
    event?.location = CGPoint(x: box.midX, y: box.midY)
    event?.postToPid(pid)
  default: throw Failure(text: "unknown action")
  }
  usleep(350_000)
}

/// The app's Chinese name. A command line program is not localized, so the bundle is read directly.
func chinese(_ url: URL) -> String? {
  let resources = url.appendingPathComponent("Contents/Resources")
  let languages = ["zh-Hans", "zh_CN", "zh-Hans-CN"]
  let table = NSDictionary(contentsOf: resources.appendingPathComponent("InfoPlist.loctable")) as? [String: [String: Any]]
  for language in languages {
    let strings = table?[language] ?? NSDictionary(contentsOf: resources.appendingPathComponent(language + ".lproj/InfoPlist.strings")) as? [String: Any]
    if let name = (strings?["CFBundleDisplayName"] ?? strings?["CFBundleName"]) as? String { return name }
  }
  return nil
}
func installed(_ name: String) -> URL? {
  let folders = ["/Applications", "/System/Applications", "/System/Applications/Utilities", "/System/Library/CoreServices", "/Users/" + NSUserName() + "/Applications"]
  let apps = folders.flatMap { folder in
    (try? FileManager.default.contentsOfDirectory(at: URL(fileURLWithPath: folder), includingPropertiesForKeys: nil))?.filter { $0.pathExtension == "app" } ?? []
  }
  return apps.first { $0.deletingPathExtension().lastPathComponent.lowercased() == name.lowercased() } ?? apps.first { chinese($0) == name }
}

func output(_ object: Any) {
  FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: object))
}

let arguments = CommandLine.arguments
do {
  switch arguments.count > 1 ? arguments[1] : "" {
  case "pdf":
    guard arguments.count > 2, let document = PDFDocument(url: URL(fileURLWithPath: arguments[2])) else { throw Failure(text: "not a readable PDF") }
    if document.isLocked { throw Failure(text: "the PDF needs a password") }
    for index in 0..<document.pageCount {
      print("[Page \(index + 1)/\(document.pageCount)]\n\(document.page(at: index)?.string ?? "")\n")
    }
  case "apps":
    let front = NSWorkspace.shared.frontmostApplication?.processIdentifier
    output(NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }.map {
      ["name": $0.localizedName ?? "", "id": $0.bundleIdentifier ?? "", "front": $0.processIdentifier == front] as [String: Any]
    })
  case "locate":
    // Name, bundle id and path of an app that is running or installed.
    let name = arguments[2], shared = NSWorkspace.shared
    let running = try? find(name)
    guard let url = running?.bundleURL ?? shared.urlForApplication(withBundleIdentifier: name) ?? installed(name),
          let id = Bundle(url: url)?.bundleIdentifier else { throw Failure(text: "not found") }
    output(["id": id, "name": running?.localizedName ?? chinese(url) ?? url.deletingPathExtension().lastPathComponent])
  case "trust": try trusted(prompt: arguments.count > 2); output(["ok": true])
  case "read": try trusted(prompt: true); output(try read(arguments[2]))
  case "act":
    try trusted(prompt: true)
    guard let input = try JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile()) as? [String: String] else { throw Failure(text: "bad input") }
    try act(input)
    output(["ok": true])
  default: throw Failure(text: "unknown command")
  }
} catch let error as Failure {
  FileHandle.standardError.write(Data(error.text.utf8))
  exit(1)
}
