// Runs the preview benchmark page in a WKWebView (the engine of the Tauri app) and writes its result.
// Usage: swift scripts/bench/runner.swift <distDir> <outFile> [--only <toolId>] [--snapshots <dir>]
import AppKit
import WebKit

func fail(_ message: String) -> Never {
    FileHandle.standardError.write("bench runner: \(message)\n".data(using: .utf8)!)
    exit(1)
}

func log(_ message: String) {
    FileHandle.standardError.write("\(message)\n".data(using: .utf8)!)
}

let args = Array(CommandLine.arguments.dropFirst())
let usage = "usage: swift scripts/bench/runner.swift <distDir> <outFile> [--only <toolId>] [--snapshots <dir>]"
guard args.count >= 2, args.count % 2 == 0 else { fail(usage) }
var options: [String: String] = [:]
for i in stride(from: 2, to: args.count, by: 2) {
    guard ["--only", "--snapshots"].contains(args[i]), options[args[i]] == nil else { fail(usage) }
    options[args[i]] = args[i + 1]
}
let distDir = URL(fileURLWithPath: args[0]).standardizedFileURL.resolvingSymlinksInPath()
let outFile = URL(fileURLWithPath: args[1])
let only = options["--only"]
let snapshotDir = options["--snapshots"].map { URL(fileURLWithPath: $0, isDirectory: true).standardizedFileURL }
guard FileManager.default.fileExists(atPath: distDir.appendingPathComponent("bench.html").path) else {
    fail("no bench.html in \(distDir.path)")
}

/// Served like Tauri serves the app: a custom scheme, so module scripts and module workers load.
let scheme = "bench"
let timeoutSeconds = 600.0
let mimeTypes = [
    "html": "text/html",
    "js": "text/javascript",
    "mjs": "text/javascript",
    "css": "text/css",
    "wasm": "application/wasm",
    "woff": "font/woff",
    "woff2": "font/woff2",
    "json": "application/json",
    "icc": "application/octet-stream",
]

/// Serves files from `distDir`; a path that resolves outside it is refused.
final class DistSchemeHandler: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return task.didFailWithError(URLError(.badURL)) }
        let file = distDir.appendingPathComponent(url.path).standardizedFileURL.resolvingSymlinksInPath()
        guard file.path.hasPrefix(distDir.path + "/") else {
            log("bench runner: refused \(url.path) (outside the dist directory)")
            return respond(task, url, status: 403, type: "text/plain", body: Data("Forbidden".utf8))
        }
        guard let data = try? Data(contentsOf: file) else {
            log("bench runner: not found \(url.path)")
            return respond(task, url, status: 404, type: "text/plain", body: Data("Not found".utf8))
        }
        let type = mimeTypes[file.pathExtension.lowercased()] ?? "application/octet-stream"
        respond(task, url, status: 200, type: type, body: data)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func respond(_ task: WKURLSchemeTask, _ url: URL, status: Int, type: String, body: Data) {
        let headers = ["Content-Type": type, "Content-Length": String(body.count), "Cache-Control": "no-store"]
        task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(body)
        task.didFinish()
    }
}

/// Writes a snapshot PNG sent by the page as base64. The page names it, so the name must be [a-z0-9-] only: the file
/// stays in the snapshots folder.
func writeSnapshot(name: String, base64: String) {
    guard let dir = snapshotDir else { return }
    guard !name.isEmpty, name.unicodeScalars.allSatisfy({ ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-" })
    else { fail("refused snapshot name \(name)") }
    guard let data = Data(base64Encoded: base64) else { fail("snapshot \(name) is not base64") }
    do {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try data.write(to: dir.appendingPathComponent("\(name).png"))
    } catch {
        fail("could not write snapshot \(name): \(error.localizedDescription)")
    }
}

/// The page talks through `window.webkit.messageHandlers.bench.postMessage({ type, text, name? })`.
final class PageMessages: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String,
            let text = body["text"] as? String
        else { return }
        switch type {
        case "result":
            do {
                try FileManager.default.createDirectory(
                    at: outFile.deletingLastPathComponent(), withIntermediateDirectories: true)
                try Data(text.utf8).write(to: outFile)
            } catch {
                fail("could not write \(outFile.path): \(error.localizedDescription)")
            }
            exit(0)
        case "error":
            fail("page error: \(text)")
        case "console":
            log("page console.error: \(text)")
        case "snapshot":
            writeSnapshot(name: body["name"] as? String ?? "", base64: text)
        default:
            log("bench: \(text)")
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        fail("the page failed to load: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        fail("the page failed to load: \(error.localizedDescription)")
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        fail("the web content process terminated")
    }
}

/// Forwards console.error, uncaught errors and unhandled rejections to the runner before the page's own scripts run.
let forwardErrors = """
    (() => {
        const post = (type, text) => window.webkit.messageHandlers.bench.postMessage({ type, text })
        const show = (v) => {
            if (v instanceof Error) return `${v.message}\\n${v.stack ?? ''}`
            if (typeof v === 'string') return v
            try { return JSON.stringify(v) } catch { return String(v) }
        }
        const consoleError = console.error.bind(console)
        console.error = (...args) => {
            post('console', args.map(show).join(' '))
            consoleError(...args)
        }
        addEventListener('error', (e) => post('error', `Uncaught ${show(e.error ?? e.message)} (${e.filename}:${e.lineno})`))
        addEventListener('unhandledrejection', (e) => post('error', `Unhandled rejection: ${show(e.reason)}`))
    })()
    """

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
// Without this, App Nap throttles the page's timers (setTimeout(16) took over 100 ms).
let activity = ProcessInfo.processInfo.beginActivity(
    options: [.userInitiated, .idleSystemSleepDisabled], reason: "preview benchmark")

let handler = DistSchemeHandler()
let messages = PageMessages()
let config = WKWebViewConfiguration()
config.setURLSchemeHandler(handler, forURLScheme: scheme)
// Nothing persists between runs (the studio settings live in localStorage outside Tauri).
config.websiteDataStore = .nonPersistent()
config.userContentController.add(messages, name: "bench")
config.userContentController.addUserScript(
    WKUserScript(source: forwardErrors, injectionTime: .atDocumentStart, forMainFrameOnly: true))

let viewSize = NSRect(x: 0, y: 0, width: 1300, height: 1250)
let webView = WKWebView(frame: viewSize, configuration: config)
webView.navigationDelegate = messages
// A visible window: a web view outside one is a hidden page, whose rendering and timers WebKit suspends.
let window = NSWindow(contentRect: viewSize, styleMask: [.titled], backing: .buffered, defer: false)
window.title = "xpen preview benchmark"
window.isReleasedWhenClosed = false
window.contentView = NSView(frame: viewSize)
window.contentView!.addSubview(webView)
window.orderFrontRegardless()

var components = URLComponents()
components.scheme = scheme
components.host = "localhost"
components.path = "/bench.html"
var query: [URLQueryItem] = []
if let only { query.append(URLQueryItem(name: "only", value: only)) }
if snapshotDir != nil { query.append(URLQueryItem(name: "snapshots", value: "1")) }
if !query.isEmpty { components.queryItems = query }
webView.load(URLRequest(url: components.url!))

Timer.scheduledTimer(withTimeInterval: timeoutSeconds, repeats: false) { _ in
    fail("timed out after \(Int(timeoutSeconds / 60)) minutes")
}
app.run()
