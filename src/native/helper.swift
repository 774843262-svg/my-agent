// Reads PDF text, and finds apps by the name the user knows them by.
// Every call is one short run: arguments in, JSON or text out.
import AppKit
import PDFKit

struct Failure: Error { let text: String }

func find(_ name: String) -> NSRunningApplication? {
  let apps = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }
  return apps.first(where: { $0.bundleIdentifier == name || $0.localizedName == name })
    ?? apps.first(where: { $0.localizedName?.lowercased() == name.lowercased() })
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
  case "locate":
    // Name, bundle id and path of an app that is running or installed.
    let name = arguments[2], shared = NSWorkspace.shared
    let running = find(name)
    guard let url = running?.bundleURL ?? shared.urlForApplication(withBundleIdentifier: name) ?? installed(name),
          let id = Bundle(url: url)?.bundleIdentifier else { throw Failure(text: "not found") }
    output(["id": id, "name": running?.localizedName ?? chinese(url) ?? url.deletingPathExtension().lastPathComponent])
  default: throw Failure(text: "unknown command")
  }
} catch let error as Failure {
  FileHandle.standardError.write(Data(error.text.utf8))
  exit(1)
}
