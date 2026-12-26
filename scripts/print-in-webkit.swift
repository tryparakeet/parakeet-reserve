// How a page prints on an iPhone, seen on a Mac: WebKit's own print, which Safari and every browser on an iPhone use, on the paper
// an iPhone gives a page when no printer is chosen (measured on one on Dec 25, 2026). The browser tests can't see it, since they
// run in Chrome, where the free weeks printed on one sheet while an iPhone took two (parakeet-app's docs/SITE-24-THE-FREE-WEEKS.md).
//
//   swiftc -O scripts/print-in-webkit.swift -o /tmp/print-in-webkit
//   /tmp/print-in-webkit https://tryparakeet.app/weeks/lent /tmp/lent.pdf        an iPhone's window and paper
//   /tmp/print-in-webkit https://tryparakeet.app/weeks/lent /tmp/lent.pdf mac    Safari's on a Mac, with half-inch margins
//
// It says how many sheets the page took. Open the PDF to look at them.

import AppKit
import PDFKit
import WebKit

/// The window counts too: on paper WebKit still goes by the rules a page has for its width.
struct Place {
  let window: NSRect
  /// In points. The iPhone's own margins stand around the page's half an inch.
  let side: Double, ends: Double
  static let iphone = Place(window: NSRect(x: 0, y: 0, width: 393, height: 852), side: 54, ends: 76)
  static let mac = Place(window: NSRect(x: 0, y: 0, width: 1280, height: 800), side: 36, ends: 36)
}

final class Printer: NSObject, WKNavigationDelegate {
  let web: WKWebView
  let window: NSWindow
  let out: URL
  let place: Place

  init(page: URL, out: URL, place: Place) {
    self.out = out
    self.place = place
    web = WKWebView(frame: place.window)
    window = NSWindow(contentRect: web.frame, styleMask: [.borderless], backing: .buffered, defer: false)
    super.init()
    window.contentView = web
    web.navigationDelegate = self
    web.load(URLRequest(url: page))
  }

  func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.printPage() }
  }

  func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { stop(error) }
  func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { stop(error) }

  func stop(_ error: Error) {
    print("The page didn't open: \(error.localizedDescription)")
    exit(1)
  }

  func printPage() {
    let info = NSPrintInfo()
    info.paperSize = NSSize(width: 612, height: 792)
    info.leftMargin = place.side
    info.rightMargin = place.side
    info.topMargin = place.ends
    info.bottomMargin = place.ends
    info.isHorizontallyCentered = false
    info.isVerticallyCentered = false
    info.jobDisposition = .save
    info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = out
    let job = web.printOperation(with: info)
    job.showsPrintPanel = false
    job.showsProgressPanel = false
    job.view?.frame = NSRect(x: 0, y: 0, width: 612, height: 792)
    job.runModal(for: window, delegate: self, didRun: #selector(done(_:success:info:)), contextInfo: nil)
  }

  @objc func done(_ job: NSPrintOperation, success: Bool, info: UnsafeMutableRawPointer?) {
    guard success, let sheets = PDFDocument(url: out)?.pageCount else {
      print("It didn't print.")
      exit(1)
    }
    print("\(sheets) \(sheets == 1 ? "sheet" : "sheets"): \(out.path)")
    exit(0)
  }
}

let args = CommandLine.arguments
guard args.count > 2, let page = URL(string: args[1]) else {
  print("Give it a page's address and where to put the PDF.")
  exit(1)
}

NSApplication.shared.setActivationPolicy(.prohibited)
let printer = Printer(page: page, out: URL(fileURLWithPath: args[2]), place: args.count > 3 && args[3] == "mac" ? .mac : .iphone)
DispatchQueue.main.asyncAfter(deadline: .now() + 60) {
  print("The page took too long to open.")
  exit(1)
}
NSApplication.shared.run()
