import XCTest

/// Real UIKit accessibility queries. Anonymous navigation plus an optional
/// genuine auth baseline; credentials go only to QA App text fields through the
/// private broker, never XCTest environment/typeText/attachments.
final class NativeQaTests: XCTestCase {
    private enum Failure: Error { case invalidIdentity, missingControl, unstableControl }
    private var stage = "identity-guard"
    private var app: XCUIApplication!

    private func prepare() throws {
        let bundle = ProcessInfo.processInfo.environment["NATIVE_QA_PACKAGE"] ?? ""
        guard bundle.range(of: "^com\\.hankhuang\\.weesh\\.qa[0-9]{12}$", options: .regularExpression) != nil else { throw Failure.invalidIdentity }
        app = XCUIApplication(bundleIdentifier: bundle)
    }
    private func checkpoint(_ value: String) {
        stage = value
        // Safe enum names only, never values/element debug descriptions.
        print("NATIVE_QA_STAGE=" + value)
    }
    private func element(_ label: String, kind: XCUIElement.ElementType = .any) -> XCUIElement {
        app.descendants(matching: kind).matching(identifier: label).firstMatch
    }
    private func scrollToward(_ control: XCUIElement, in scroller: XCUIElement) {
        let target = control.exists ? control.frame : CGRect.null
        let viewport = scroller.frame
        // Dismissing the keyboard can expand the viewport while keeping the
        // old content offset. An offscreen field may then be above us; blindly
        // swiping up makes it impossible to reach.
        if scroller.identifier == "discovery-outer-scroll" || scroller.frame.minX <= app.frame.minX + 8 && scroller.frame.width >= app.frame.width - 16 {
            let up = !(control.exists && !target.isEmpty && target.maxY <= viewport.minY)
            let start=scroller.coordinate(withNormalizedOffset:CGVector(dx:0.02,dy:up ? 0.8:0.2))
            let end=scroller.coordinate(withNormalizedOffset:CGVector(dx:0.02,dy:up ? 0.2:0.8))
            start.press(forDuration:0.05,thenDragTo:end)
        } else if control.exists && !target.isEmpty && target.maxY <= viewport.minY {
            scroller.swipeDown()
        } else {
            scroller.swipeUp()
        }
    }
    private func visibleVerticalScroller() -> XCUIElement? {
        // A horizontal status-tab strip can be the first accessibility
        // ScrollView. Swiping it vertically may tap another status instead of
        // exposing an offscreen field in the product list below.
        let outer=app.scrollViews.matching(identifier:"discovery-outer-scroll").firstMatch
        if outer.exists && outer.isHittable {return outer}
        return (app.scrollViews.allElementsBoundByIndex + app.collectionViews.allElementsBoundByIndex)
            .filter { $0.exists && $0.isHittable && $0.frame.height >= 120 }
            .max { $0.frame.height < $1.frame.height }
    }
    @discardableResult private func required(_ label: String, scroll: Bool = false, kind: XCUIElement.ElementType = .any, timeout: TimeInterval = 12) throws -> XCUIElement {
        let deadline = Date().addingTimeInterval(timeout)
        repeat {
            let control = element(label, kind: kind)
            if control.exists && (!scroll || control.isHittable) { return control }
            if scroll {
                // Do not swipe a background/covered scroll view belonging to
                // a screen underneath a native Modal or keyboard.
                let scroller = visibleVerticalScroller()
                if let scroller { scrollToward(control, in: scroller) }
                let observed = element(label, kind: kind)
                if observed.exists && observed.isHittable { return observed }
            }
            Thread.sleep(forTimeInterval: 0.12)
        } while Date() < deadline
        throw Failure.missingControl
    }
    @discardableResult private func requiredWithFineVerticalScroll(_ label: String) throws -> XCUIElement {
        for _ in 0..<16 {
            let control = element(label)
            if control.exists && control.isHittable { return control }
            guard let scroller = visibleVerticalScroller() else {
                // Some React Native FlatList builds expose the list as a
                // generic view. Gesture inside this modal's content viewport,
                // never on the horizontal tab rail or another application.
                let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72))
                let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.52))
                start.press(forDuration: 0.05, thenDragTo: end)
                continue
            }
            let above = control.exists && !control.frame.isEmpty && control.frame.maxY <= scroller.frame.minY
            let start = scroller.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: above ? 0.45 : 0.70))
            let end = scroller.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: above ? 0.65 : 0.50))
            start.press(forDuration: 0.05, thenDragTo: end)
        }
        throw Failure.missingControl
    }
    @discardableResult private func requiredWithModalGutterScroll(_ label: String) throws -> XCUIElement {
        // The marketing card sits below several multiline fields. Scroll in
        // the card's right gutter so UIKit text input does not capture a drag.
        for _ in 0..<8 {
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.90, dy: 0.76))
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.90, dy: 0.49))
            start.press(forDuration: 0.05, thenDragTo: end)
            let control = element(label, kind: .button)
            checkpoint("my-listings-marketing-query")
            if control.exists {
                checkpoint("my-listings-marketing-found")
                let frame = control.frame
                let viewport = app.frame
                if frame.height >= 44 && frame.minX >= 0 && frame.maxX <= viewport.maxX &&
                    frame.minY >= 120 && frame.maxY <= viewport.maxY - 20 { return control }
            }
            checkpoint("my-listings-marketing-not-visible")
        }
        throw Failure.missingControl
    }
    private func selectWishlistChoice(_ title: String) throws {
        // RN radio rows combine the list title and privacy/capacity text into
        // one public AX label. Match the known synthetic title prefix rather
        // than assuming its nested Text is an independent UIKit button.
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", title)).firstMatch
        let deadline = Date().addingTimeInterval(20)
        repeat {
            if row.exists && row.isEnabled && row.isHittable && row.frame.height >= 44 {
                row.tap(); return
            }
            if let scroller = visibleVerticalScroller() { scrollToward(row, in: scroller) }
            Thread.sleep(forTimeInterval: 0.12)
        } while Date() < deadline
        throw Failure.missingControl
    }
    private func publicInputControl(_ label: String) throws -> XCUIElement {
        let deadline = Date().addingTimeInterval(12)
        repeat {
            for kind in [XCUIElement.ElementType.textField, .textView] {
                let control = element(label, kind: kind)
                // React Native multiline TextInput can remain reported as
                // disabled by XCUIAutomation even while UIKit accepts input.
                // Limit that compatibility path to the synthetic chat field.
                if control.exists && control.isHittable && (control.isEnabled || label == "商品聊天訊息") { return control }
            }
            // The chat composer is fixed below the message list. Scrolling the
            // inverted list cannot expose its input, and can obscure the
            // original accessibility failure before it is diagnosed.
            if label != "商品聊天訊息", let scroller = visibleVerticalScroller() {
                let field = element(label, kind: .textField)
                scrollToward(field.exists ? field : element(label, kind: .textView), in: scroller)
            }
            Thread.sleep(forTimeInterval: 0.12)
        } while Date() < deadline
        if label == "商品聊天訊息" {
            let field = element(label, kind: .textView)
            if !field.exists { checkpoint("chat-input-missing") }
            else if !field.isHittable { checkpoint(field.frame.intersects(app.frame) ? "chat-input-visible-unhittable" : "chat-input-offscreen") }
            else { checkpoint("chat-input-unavailable") }
        }
        throw Failure.missingControl
    }
    private func tap(_ label: String, kind: XCUIElement.ElementType = .button) throws {
        let deadline = Date().addingTimeInterval(12)
        var prior = CGRect.null
        var stable = 0
        repeat {
            // Headings and buttons can share public labels (e.g. "登入").
            // Restrict actionable controls by UIKit accessibility type rather
            // than accepting the first static text with the same name.
            let control = try required(label, scroll: true, kind: kind)
            let frame = control.frame
            if control.isEnabled && control.isHittable && !frame.isEmpty {
                stable = frame == prior ? stable + 1 : 1
                prior = frame
                if stable >= 3 { control.tap(); return }
            } else { stable = 0; prior = .null }
            Thread.sleep(forTimeInterval: 0.12)
        } while Date() < deadline
        throw Failure.unstableControl
    }
    private func reportFailure() {
        XCTFail("Isolated iOS QA failed at " + stage + "; raw diagnostics withheld")
        if app != nil && app.state != .notRunning { app.terminate() }
    }
    private func tabIdentifier(_ label: String) throws -> String {
        let identifiers = ["首頁": "wishlist-tab-home", "願望": "wishlist-tab-wishes", "探索": "wishlist-tab-explore", "社交": "wishlist-tab-social", "我的": "wishlist-tab-account"]
        guard let identifier = identifiers[label] else { throw Failure.invalidIdentity }
        return identifier
    }
    private func tapTab(_ label: String) throws {
        let identifier = try tabIdentifier(label)
        try required(identifier)
        guard app.descendants(matching: .any).matching(identifier: identifier).count == 1 else { throw Failure.invalidIdentity }
        // RN tab semantics are not UIButton semantics. The unique public ID
        // addresses only the actionable tab, never a same-named text heading.
        try tap(identifier, kind: .any)
    }
    private func safeScreenshot(_ name: String) throws {
        guard app.state == .runningForeground, ["qa-guest-list","qa-guest-detail","qa-guest-map","qa-terms-before-auth","qa-optional-phone-register","qa-review-report-receipt","qa-review-blocked","qa-listing-batch-header","qa-map-stack-drag","qa-map-stack-blank-collapsed","qa-map-stack-os-reduced","qa-map-default-collapsed","qa-map-information","qa-map-wishlist-choice","qa-batch-draft-confirm","qa-batch-draft-empty","qa-batch-draft-reopened","qa-map-price-card","qa-map-price-source","qa-map-price-detail","qa-map-thirty-six","qa-map-wishlist-saved","qa-golden-discovery-list", "qa-golden-discovery-detail", "qa-golden-discovery-map", "qa-product-notice", "qa-home", "qa-home-visual-collapsed", "qa-home-visual-expanded", "qa-home-visual-scrolled", "qa-golden-wish-cards", "qa-golden-wish-editor", "qa-golden-wish-currency", "qa-marketplace", "qa-chat-transition", "qa-chat", "qa-social-inbox", "qa-meetup", "qa-meetup-submit-state", "qa-chat-meetup-preview", "qa-chat-history-oldest", "qa-wish", "qa-listing-batch", "qa-photo-picker", "qa-photo-selected", "qa-listing-photo", "qa-listing-resumed", "qa-two-selected", "qa-two-listing", "qa-ai-photo", "qa-ai-resumed", "qa-two-ai-photo", "qa-two-ai-resumed", "qa-two-ai-published", "qa-external-map", "qa-external-list", "qa-external-detail", "qa-external-wish-map", "qa-external-wish-list", "qa-account", "qa-my-listings", "qa-my-listings-edit-opening", "qa-my-listings-edit", "qa-my-listings-marketing-entry", "qa-my-listings-marketing-open", "qa-deleted"].contains(name) else { throw Failure.invalidIdentity }
        for label in ["手機號碼或 Email", "密碼", "新密碼", "再次輸入新密碼", "刪除帳號的目前密碼", "Email 驗證連結或驗證碼", "密碼重設連結或驗證碼"] {
            let privateControl = element(label)
            if name == "qa-optional-phone-register", privateControl.exists {
                let value = privateControl.value as? String
                guard value == nil || value == "" || value == label else { throw Failure.invalidIdentity }
            } else { guard !privateControl.exists || !privateControl.isHittable else { throw Failure.invalidIdentity } }
        }
        // Debug LogBox uses a short-lived collapsed toast which is absent from
        // Release builds. Let it expire before visual acceptance while still
        // failing if an accessible warning surface remains.
        Thread.sleep(forTimeInterval: 3)
        let warningBanner = element("Open debugger to view warnings.")
        if warningBanner.exists {
            guard warningBanner.isHittable else { throw Failure.unstableControl }
            warningBanner.tap()
            Thread.sleep(forTimeInterval: 0.5)
            let diagnostic = XCTAttachment(screenshot: app.screenshot())
            diagnostic.name = "qa-warning-diagnostic"; diagnostic.lifetime = .keepAlways; add(diagnostic)
            checkpoint("unexpected-logbox-warning")
            throw Failure.invalidIdentity
        }
        if ["qa-home-visual-collapsed", "qa-home-visual-expanded", "qa-home-visual-scrolled", "qa-golden-wish-cards", "qa-golden-wish-editor", "qa-golden-wish-currency", "qa-marketplace", "qa-chat-transition", "qa-chat", "qa-social-inbox", "qa-meetup", "qa-chat-meetup-preview", "qa-chat-history-oldest", "qa-external-map", "qa-external-list", "qa-external-detail", "qa-external-wish-map", "qa-external-wish-list", "qa-account", "qa-my-listings", "qa-my-listings-edit-opening", "qa-my-listings-edit"].contains(name) { try dismissCollapsedDebugWarningToastIfPresent() }
        let screenshot = app.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name; attachment.lifetime = .keepAlways; add(attachment)
    }
    private func syntheticBatchPhotoOffsets(requireOrange: Bool = true) throws -> (CGVector?, CGVector) {
        guard abs(app.frame.width - 402) < 1, abs(app.frame.height - 874) < 1,
              let image = app.screenshot().image.cgImage, image.width == 1206, image.height == 2622 else { throw Failure.invalidIdentity }
        let width = image.width, height = image.height
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        return try pixels.withUnsafeMutableBytes { raw in
            guard let base = raw.baseAddress,
                  let context = CGContext(data: base, width: width, height: height, bitsPerComponent: 8,
                    bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                    bitmapInfo: CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue) else { throw Failure.invalidIdentity }
            context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
            let bytes = raw.bindMemory(to: UInt8.self)
            for upsideDown in [false, true] {
                var orange: CGVector?, blue: CGVector?
                for row in 0..<4 {
                    for column in 0..<3 {
                        var orangePixels = 0, bluePixels = 0
                        for y in stride(from: Int((326 + row * 134 + 10) * 3), to: Int((326 + row * 134 + 120) * 3), by: 15) {
                            for x in stride(from: (column * 134 + 10) * 3, to: (column * 134 + 120) * 3, by: 15) {
                                let offset = ((upsideDown ? height - 1 - y : y) * width + x) * 4
                                let red = Int(bytes[offset]), green = Int(bytes[offset + 1]), cobalt = Int(bytes[offset + 2])
                                if red > 120 && red * 10 > green * 14 && green * 10 > cobalt * 12 { orangePixels += 1 }
                                if cobalt > 80 && cobalt * 10 > red * 12 && cobalt * 10 > green * 12 { bluePixels += 1 }
                            }
                        }
                        // The picker's bottom selection tray covers the
                        // fourth row's center. Tap its visible upper third.
                        let tile = CGVector(dx: Double(column * 134 + 67) / 402, dy: Double(326 + row * 134 + (row >= 3 ? 35 : 67)) / 874)
                        if orange == nil && orangePixels >= 30 && bluePixels < 30 { orange = tile }
                        if blue == nil && bluePixels >= 80 && orangePixels < 30 { blue = tile }
                    }
                }
                if let blue, !requireOrange || orange != nil { return (orange, blue) }
            }
            throw Failure.missingControl
        }
    }
    private func hasCollapsedDebugWarningToast(_ screenshot: XCUIScreenshot) -> Bool {
        guard let image = screenshot.image.cgImage, let data = image.dataProvider?.data, let bytes = CFDataGetBytePtr(data), image.bitsPerComponent == 8,
          image.bitsPerPixel >= 24, image.width > 100, image.height > 100 else { return false }
        let x = min(image.width - 1, Int(Double(image.width) * 0.75))
        let y = min(image.height - 1, Int(Double(image.height) * 0.91))
        let offset = y * image.bytesPerRow + x * (image.bitsPerPixel / 8)
        return max(bytes[offset], bytes[offset + 1], bytes[offset + 2]) < 100
    }
    private func dismissCollapsedDebugWarningToastIfPresent() throws {
        let before = app.screenshot()
        guard hasCollapsedDebugWarningToast(before) else { return }
        checkpoint("debug-warning-toast-dismissed")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.91)).tap()
        Thread.sleep(forTimeInterval: 0.5)
        let after = app.screenshot()
        if hasCollapsedDebugWarningToast(after) {
            let beforeAttachment = XCTAttachment(screenshot: before)
            beforeAttachment.name = "qa-debug-warning-before"
            beforeAttachment.lifetime = .keepAlways
            add(beforeAttachment)
            let afterAttachment = XCTAttachment(screenshot: after)
            afterAttachment.name = "qa-debug-warning-after"
            afterAttachment.lifetime = .keepAlways
            add(afterAttachment)
            throw Failure.unstableControl
        }
    }
    private func publicText(_ label: String, value: String, kind: XCUIElement.ElementType = .textField, replace: Bool = false) throws {
        let prefixes = ["清單名稱": "public-list", "願望名稱": "public-wish", "最高預算": "public-budget", "輸入刪除帳號以確認": "deletion-confirmation",
          "搜尋商品名稱與說明": "public-market-search", "商品聊天訊息": "public-chat-message", "私密面交地點名稱": "public-meetup-place",
          "第1件商品名稱": "public-listing-title", "縣市": "public-listing-county", "行政區": "public-listing-district",
          "位置緯度": "public-listing-latitude", "位置經度": "public-listing-longitude", "第1件售價 TWD": "public-listing-price"]
        guard let prefix = prefixes[label] else { throw Failure.invalidIdentity }
        guard [.textField, .textView, .any].contains(kind) else { throw Failure.invalidIdentity }
        let initial = kind == .any ? try publicInputControl(label) : try required(label, scroll: true, kind: kind)
        let resolvedKind = initial.elementType
        guard [.textField, .textView].contains(initial.elementType),
          PublicInputState.classify(nil, label: label, expected: value) != .invalidExpected else { throw Failure.invalidIdentity }
        try tap(label, kind: resolvedKind)
        // The keyboard can change bounds AFTER a stable tap. Observe a bounded
        // settling period and use the newly queried control, not the pre-tap
        // AX reference. This is read-only: no second tap, text replay or swipe.
        // Ambiguity still fails immediately; hidden/moving controls never pass.
        checkpoint(prefix + "-control-settling")
        let settledDeadline = Date().addingTimeInterval(4)
        var settled: XCUIElement?
        var priorFrame = CGRect.null
        var stableSamples = 0
        var observedVisible = false
        repeat {
            let visible = app.descendants(matching: resolvedKind).matching(identifier: label).allElementsBoundByIndex.filter { $0.exists && $0.isHittable }
            if visible.count > 1 {
                checkpoint(prefix + "-control-multiple")
                throw Failure.invalidIdentity
            }
            if let current = visible.first, (current.isEnabled || label == "商品聊天訊息"), !current.frame.isEmpty {
                observedVisible = true
                let frame = current.frame
                stableSamples = frame == priorFrame ? stableSamples + 1 : 1
                priorFrame = frame
                if stableSamples >= 3 { settled = current; break }
            } else { stableSamples = 0; priorFrame = .null }
            Thread.sleep(forTimeInterval: 0.12)
        } while Date() < settledDeadline
        guard var control = settled else {
            checkpoint(prefix + (observedVisible ? "-control-unstable" : "-control-missing"))
            throw Failure.unstableControl
        }
        checkpoint(prefix + "-control-settled")
        // Only public synthetic product data/confirmation, never credentials.
        let deletionConfirmation = label == "輸入刪除帳號以確認"
        let searchSubmission = label == "搜尋商品名稱與說明"
        if deletionConfirmation { checkpoint("deletion-confirmation-typing") }
        if replace {
            guard label == "第1件售價 TWD", let old = control.value as? String, old.count <= 8,
                  old.range(of: "^[0-9]*$", options: .regularExpression) != nil else { throw Failure.invalidIdentity }
            if !old.isEmpty { control.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: old.count)) }
        }
        control.typeText(value)
        func publicValueState() -> String {
            return PublicInputState.classify(control.value as? String, label: label, expected: value).rawValue
        }
        func awaitedPublicValueState() -> String {
            let deadline = Date().addingTimeInterval(2)
            var state = publicValueState()
            while state != "matched" && Date() < deadline {
                Thread.sleep(forTimeInterval: 0.1)
                state = publicValueState()
            }
            return state
        }
        let valueCheckpoint = deletionConfirmation ? "deletion-confirmation-value-" : "public-input-value-"
        var valueState = awaitedPublicValueState()
        checkpoint(valueCheckpoint + valueState)
        if valueState != "matched" {
            // iOS synthetic typing can very occasionally substitute or omit a
            // public QA character. Reacquire the same unique, non-secure field,
            // clear only its bounded public value and retry exactly once.
            checkpoint(prefix + "-bounded-retry")
            control = try required(label, scroll: true, kind: resolvedKind)
            guard control.elementType != .secureTextField, let observed = control.value as? String, observed.count <= 80 else { throw Failure.invalidIdentity }
            try tap(label, kind: resolvedKind)
            if PublicInputState.classify(observed, label: label, expected: value) != .placeholder && !observed.isEmpty {
                control.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: observed.count))
            }
            control.typeText(value)
            valueState = awaitedPublicValueState()
            checkpoint(valueCheckpoint + "retry-" + valueState)
        }
        guard valueState == "matched" else { throw Failure.invalidIdentity }
        if label == "縣市" || label == "行政區" {
            // The next location field can be below the iOS keyboard after
            // KeyboardAvoidingView resizes the modal. Submit only this
            // already-verified, public single-line field, then re-verify it.
            checkpoint(prefix + "-return")
            control.typeText("\n")
            valueState = awaitedPublicValueState()
            checkpoint(valueCheckpoint + "return-" + valueState)
            guard valueState == "matched" else { throw Failure.invalidIdentity }
        }
        if deletionConfirmation || searchSubmission {
            // Submit this single-line public text field through the real
            // keyboard Return key. Search runs its read-only submit callback;
            // deletion only blurs and cannot dismiss the second confirmation.
            checkpoint(deletionConfirmation ? "deletion-confirmation-return" : "public-market-search-return")
            control.typeText("\n")
            valueState = awaitedPublicValueState()
            checkpoint(valueCheckpoint + "return-" + valueState)
            guard valueState == "matched" else { throw Failure.invalidIdentity }
        }
    }
    private func privateInput(_ action: String) throws {
        guard ["login-buyer", "deletion-buyer"].contains(action),
          let portText = ProcessInfo.processInfo.environment["NATIVE_QA_INPUT_PORT"],
          portText.range(of: "^[0-9]{4,5}$", options: .regularExpression) != nil,
          let port = Int(portText), port >= 1024 && port <= 65535,
          let bundle = ProcessInfo.processInfo.environment["NATIVE_QA_PACKAGE"]
        else { throw Failure.invalidIdentity }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil; configuration.httpCookieStorage = nil; configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForRequest = 12; configuration.timeoutIntervalForResource = 12
        let session = URLSession(configuration: configuration)
        var request = URLRequest(url: URL(string: "http://127.0.0.1:" + String(port) + "/request/" + action)!, cachePolicy: .reloadIgnoringLocalCacheData)
        request.setValue(bundle, forHTTPHeaderField: "x-wishlist-qa-bundle")
        let completed = expectation(description: "Private QA native input completed")
        var success = false
        session.dataTask(with: request) { data, response, _ in
            if (response as? HTTPURLResponse)?.statusCode == 200, let data = data, data.count <= 32,
              let result = (try? JSONSerialization.jsonObject(with: data)) as? [String: Bool], result == ["ok": true] { success = true }
            completed.fulfill()
        }.resume()
        wait(for: [completed], timeout: 13)
        session.finishTasksAndInvalidate()
        guard success else { throw Failure.invalidIdentity }
    }
    func test01AnonymousForms() {
        do {
            try prepare()
            app.launch()
            checkpoint("product-notice")
            let notice = try required("我了解，繼續使用", scroll: true)
            guard app.state == .runningForeground else { throw Failure.invalidIdentity }
            for label in ["手機號碼或 Email", "密碼", "新密碼", "Email 驗證連結或驗證碼", "密碼重設連結或驗證碼"] {
                guard !element(label).exists else { throw Failure.invalidIdentity }
            }
            let attachment = XCTAttachment(screenshot: app.screenshot())
            attachment.name = "qa-product-notice"
            attachment.lifetime = .keepAlways
            add(attachment)
            // Product change notice acknowledgement, not platform terms consent.
            guard notice.isEnabled else { throw Failure.unstableControl }
            try tap("我了解，繼續使用")
            checkpoint("guest-public-discovery")
            try required("訪客瀏覽 · 不需要建立帳號")
            guard !element("使用條款與社群安全").exists && !element("密碼").exists else { throw Failure.invalidIdentity }
            try required("查看商品：Native QA Switch OLED", scroll: true, timeout: 25)
            try safeScreenshot("qa-guest-list")
            try tap("查看商品：Native QA Switch OLED")
            try required("聊聊詢問", scroll: true)
            try safeScreenshot("qa-guest-detail")
            try tap("聊聊詢問")
            try required("使用條款與社群安全")
            guard !element("密碼").exists else { throw Failure.invalidIdentity }
            try safeScreenshot("qa-terms-before-auth")
            try tap("先逛逛，不登入")
            try required("聊聊詢問", scroll: true)
            try tap("返回探索")
            try tap("切換地圖瀏覽", kind: .any)
            try required("搜尋目前地圖範圍", scroll: true)
            try safeScreenshot("qa-guest-map")
            try tap("商品列表", kind: .any)
            try tap("登入或建立帳號")
            try acceptVisibleTerms()
            checkpoint("anonymous-login")
            try required("手機號碼或 Email")
            try required("密碼")
            checkpoint("anonymous-register")
            try tap("建立帳號")
            for label in ["顯示名稱", "手機號碼（選填）", "Email", "新密碼", "再次輸入新密碼"] { try required(label, scroll: true) }
            try safeScreenshot("qa-optional-phone-register")
            if ProcessInfo.processInfo.environment["NATIVE_QA_REVIEW_REMEDIATION"] == "1" { try tap("返回訪客瀏覽"); return }
            // Registration returns through its "已有帳號？登入" line; sign-in itself lists no recovery steps.
            try tap("登入")
            checkpoint("anonymous-login-links")
            try required("手機號碼或 Email")
            for label in ["返回登入", "重新寄送驗證信", "我已有驗證連結", "我已有重設連結"] {
                guard !element(label, kind: .button).exists else { throw Failure.invalidIdentity }
            }
            checkpoint("anonymous-forgot")
            try tap("忘記密碼")
            try required("註冊時的 Email")
            checkpoint("anonymous-reset")
            try tap("我已有重設連結")
            for label in ["密碼重設連結或驗證碼", "新密碼", "再次輸入新密碼"] { try required(label, scroll: true) }
            // A spent link leads back to requesting a new one, then to sign-in. The resend and
            // verification steps open only after a rejected sign-in, a registration or a link.
            try tap("重新申請密碼重設信")
            try required("註冊時的 Email")
            try tap("返回登入")
            checkpoint("anonymous-final-login")
            try required("手機號碼或 Email")
            guard !app.buttons["我的"].exists else { throw Failure.invalidIdentity }
        } catch { reportFailure() }
    }
    func test02ActualRestartRemainsAnonymous() {
        do {
            try prepare()
            checkpoint("actual-anonymous-restart")
            app.terminate()
            app.launch()
            try required("訪客瀏覽 · 不需要建立帳號")
            try required("查看商品：Native QA Switch OLED", scroll: true, timeout: 25)
            guard !element("密碼").exists && !app.buttons["我的"].exists && !element("我了解，繼續使用").exists else { throw Failure.invalidIdentity }
        } catch { reportFailure() }
    }
    private func acceptVisibleTerms() throws {
        // Real visible agreement for this isolated synthetic adult fixture;
        // never manufacture a stored acceptance or bypass the auth UI.
        if element("使用條款與社群安全").waitForExistence(timeout: 3) {
            checkpoint("synthetic-terms-visible-confirmation")
            // System accessibility sizes make the complete policy much longer.
            // Read through the real scroll view before requiring the checkbox;
            // keep the ordinary control deadline unchanged everywhere else.
            try required("☐ 我已年滿 18 歲，已閱讀並同意使用條款及社群規範，並知悉隱私政策。", scroll: true, timeout: 45)
            checkpoint("synthetic-terms-checkbox-visible")
            try tap("☐ 我已年滿 18 歲，已閱讀並同意使用條款及社群規範，並知悉隱私政策。", kind: .any)
            checkpoint("synthetic-terms-checked")
            try required("同意並繼續", scroll: true)
            try tap("同意並繼續")
        }
    }
    private func loginBuyerAndRequireTabs() throws {
        app.launchEnvironment["NATIVE_QA_INPUT_PORT"] = ProcessInfo.processInfo.environment["NATIVE_QA_INPUT_PORT"]
        app.launch()
        if try element(tabIdentifier("首頁")).waitForExistence(timeout: 2) { return }
        checkpoint("authenticated-product-notice")
        if element("我了解，繼續使用").exists {
            try required("我了解，繼續使用", scroll: true)
            try safeScreenshot("qa-product-notice")
            try tap("我了解，繼續使用")
        }
        try tap("登入或建立帳號")
        try acceptVisibleTerms()
        checkpoint("real-login-native-input")
        try required("手機號碼或 Email"); try required("密碼")
        try privateInput("login-buyer")
        try tap("登入")
        checkpoint("authenticated-five-tabs")
        for label in ["首頁", "願望", "探索", "社交", "我的"] { try required(tabIdentifier(label)) }
        try safeScreenshot("qa-home")
    }
    private func openMarketplaceListing(search: Bool) throws {
        try tapTab("探索")
        if search { try publicText("搜尋商品名稱與說明", value: "Native QA Switch OLED"); try tap("搜尋商品") }
        try required("查看商品：Native QA Switch OLED", scroll: true, kind: .button)
        try tap("查看商品：Native QA Switch OLED")
        try required("商品詳情")
        try required("聊聊詢問", scroll: true)
    }
    func test03RealLoginMarketplaceDiscovery() {
        executionTimeAllowance = 120
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("marketplace-search-list")
            try openMarketplaceListing(search: true)
            try safeScreenshot("qa-marketplace")
            checkpoint("marketplace-discovery-complete")
            app.terminate()
        } catch { reportFailure() }
    }
    func test04RealLoginMarketplaceChat() {
        executionTimeAllowance = 120
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("marketplace-chat-listing")
            try openMarketplaceListing(search: false)
            checkpoint("marketplace-contact-seller")
            try tap("聊聊詢問")
            checkpoint("marketplace-chat-input")
            try required("NT$7,500")
            try required("週日下午可以，請先提出預約。", scroll: true)
            try safeScreenshot("qa-chat-transition")
            try publicInputControl("商品聊天訊息")
            checkpoint("marketplace-send-message")
            try publicText("商品聊天訊息", value: "NativeQAChatSmoke", kind: .any)
            try tap("傳送")
            try required("NativeQAChatSmoke", scroll: true)
            try safeScreenshot("qa-chat")
            if ProcessInfo.processInfo.environment["NATIVE_QA_REVIEW_REMEDIATION"] == "1" {
                checkpoint("review-report-visible")
                try tap("檢舉聊天內容或對方")
                try tap("送出檢舉")
                try required("完成，返回聊天", scroll: true)
                try safeScreenshot("qa-review-report-receipt")
                try tap("完成，返回聊天")
                try tap("封鎖")
                try required("解除封鎖")
                try required("已封鎖，停止傳送新訊息；歷史仍可查看。")
                guard !element("傳送").isEnabled else { throw Failure.invalidIdentity }
                try safeScreenshot("qa-review-blocked")
                try tap("解除封鎖")
                try required("封鎖")
                checkpoint("review-report-block-complete")
            }
            try tap("返回")
            try tapTab("社交")
            try required("聊天與面交")
            try required("Native QA Switch OLED，與QA seller聊天", scroll: true, kind: .button)
            try safeScreenshot("qa-social-inbox")
            checkpoint("marketplace-chat-complete")
            app.terminate()
        } catch { reportFailure() }
    }
    func test05RealLoginMarketplaceMeetup() {
        executionTimeAllowance = 120
        do {
            try prepare()
            let largeType = ProcessInfo.processInfo.environment["NATIVE_QA_CONTENT_SIZE"] == "accessibility-large"
            try loginBuyerAndRequireTabs()
            checkpoint("marketplace-meetup-listing")
            try openMarketplaceListing(search: false)
            try tap("聊聊詢問")
            checkpoint("marketplace-meetup-chat-input")
            try required("NT$7,500")
            try required("週日下午可以，請先提出預約。", scroll: true)
            try safeScreenshot("qa-chat-transition")
            try publicInputControl("商品聊天訊息")
            try publicText("商品聊天訊息", value: "NativeQAChatSmoke", kind: .any)
            try tap("傳送")
            try required("NativeQAChatSmoke", scroll: true)
            checkpoint("marketplace-meetup-proposal")
            try tap("查看或提議面交預約")
            try required("面交預約", scroll: true)
            try tap("提出面交邀約")
            try publicText("私密面交地點名稱", value: "TaipeiStationQA")
            checkpoint("marketplace-meetup-keyboard-dismiss")
            try required("私密面交地點名稱", kind: .textField).typeText("\n")
            let keyboardDeadline = Date().addingTimeInterval(4)
            while app.keyboards.firstMatch.exists && Date() < keyboardDeadline { Thread.sleep(forTimeInterval: 0.12) }
            guard !app.keyboards.firstMatch.exists else { throw Failure.unstableControl }
            checkpoint("marketplace-meetup-submit")
            try tap("送出面交邀約")
            Thread.sleep(forTimeInterval: 1)
            try safeScreenshot("qa-meetup-submit-state")
            try required("提議中", scroll: true)
            try required("TaipeiStationQA", scroll: true)
            try safeScreenshot("qa-meetup")
            try tap("返回聊天")
            checkpoint("marketplace-meetup-current-preview")
            let latest = try required("NativeQAChatSmoke")
            if largeType { guard latest.isHittable else { throw Failure.missingControl } }
            let summary = try required("查看面交預約詳情並確認或調整", scroll: !largeType, kind: .button)
            try safeScreenshot("qa-chat-meetup-preview")
            let onePhysicalPixel = 1.0 / UIScreen.main.scale
            print("NATIVE_QA_PUBLIC_PREVIEW_HEIGHT=" + String(describing: summary.frame.height))
            // AX excludes a fractional border pixel on Retina displays. Keep
            // the44pt target while allowing at most one physical pixel of rounding.
            guard summary.isHittable, summary.frame.height + onePhysicalPixel + 0.001 >= 44 else { throw Failure.unstableControl }
            if largeType {
                guard (summary.value as? String)?.contains("TaipeiStationQA") == true else { throw Failure.invalidIdentity }
            } else {
                try required("面交預約 · 提議中")
                try required("TaipeiStationQA")
            }
            checkpoint("marketplace-meetup-refresh")
            try tap("更新聊天")
            let refreshed = try required("查看面交預約詳情並確認或調整", kind: .button)
            if largeType { guard (refreshed.value as? String)?.contains("TaipeiStationQA") == true else { throw Failure.invalidIdentity } }
            else { try required("TaipeiStationQA") }
            checkpoint("marketplace-meetup-refresh-verified")
            if ProcessInfo.processInfo.environment["NATIVE_QA_ACCESSIBILITY_AUDIT"] == "1" {
                checkpoint("marketplace-meetup-accessibility-audit")
                if #available(iOS 17.0, *) { try app.performAccessibilityAudit() }
                else { throw Failure.invalidIdentity }
            }
            checkpoint("marketplace-meetup-history-scroll")
            let oldestText = "您好，這台目前還在。"
            var oldest = element(oldestText, kind: .staticText)
            for _ in 0..<8 where !oldest.exists || !oldest.isHittable {
                guard let scroller = visibleVerticalScroller() else { throw Failure.missingControl }
                scroller.swipeDown()
                oldest = element(oldestText, kind: .staticText)
            }
            guard oldest.exists && oldest.isHittable else { throw Failure.missingControl }
            try safeScreenshot("qa-chat-history-oldest")
            checkpoint("marketplace-meetup-complete")
            app.terminate()
        } catch { reportFailure() }
    }
    func test06RealLoginWishlistDeletionAndRestart() {
        executionTimeAllowance = 120
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("create-private-list")
            checkpoint("open-wishes-tab")
            try tapTab("願望")
            checkpoint("open-private-list-editor")
            try tap("建立願望清單")
            checkpoint("private-list-public-input")
            try publicText("清單名稱", value: "Native QA wishlist")
            try required("私人清單（預設） · 點擊切換", scroll: true)
            checkpoint("private-list-submit-and-ack")
            try tap("儲存")
            try required("Native QA wishlist", scroll: true)
            let savedDeadline = Date().addingTimeInterval(8)
            while (element("清單名稱").exists || element("處理願望中").exists) && Date() < savedDeadline { Thread.sleep(forTimeInterval: 0.12) }
            guard !element("清單名稱").exists && !element("處理願望中").exists else { throw Failure.unstableControl }
            checkpoint("create-private-budget-wish")
            try tap("新增願望")
            try publicText("願望名稱", value: "Nintendo Switch OLED")
            try publicText("最高預算", value: "8000")
            try tap("儲存")
            try required("Nintendo Switch OLED", scroll: true); try required("最高預算 TWD 8000", scroll: true)
            try safeScreenshot("qa-wish")
            checkpoint("account-deletion-impact")
            try tapTab("我的"); try tap("刪除本人帳號與資料")
            try required("刪除影響盤點")
            try required("刪除帳號的目前密碼", scroll: true)
            checkpoint("deletion-password-native-input")
            try privateInput("deletion-buyer")
            checkpoint("deletion-confirmation-public-input")
            try publicText("輸入刪除帳號以確認", value: "刪除帳號")
            checkpoint("deletion-confirmation-submit")
            try tap("永久刪除本人帳號")
            checkpoint("second-native-deletion-alert")
            let alert = app.alerts.firstMatch
            guard alert.waitForExistence(timeout: 5) else { throw Failure.missingControl }
            let confirmation = alert.buttons["永久刪除"]
            guard confirmation.exists && confirmation.isHittable && confirmation.isEnabled else { throw Failure.missingControl }
            confirmation.tap()
            checkpoint("durable-erasure-and-device-cleanup")
            checkpoint("deletion-completion-heading")
            try required("帳號已確認刪除", scroll: true)
            checkpoint("deletion-device-clean-proof")
            try required("deletion-device-clean-proof")
            checkpoint("deletion-safe-completion-screenshot")
            try safeScreenshot("qa-deleted")
            checkpoint("deletion-finish-recovery")
            try tap("清除恢復資料並返回登入確認")
            checkpoint("deletion-returned-login")
            try required("手機號碼或 Email")
            guard !app.buttons["我的"].exists else { throw Failure.invalidIdentity }
            checkpoint("actual-post-deletion-restart")
            app.terminate(); app.launch()
            try required("手機號碼或 Email")
            guard !app.buttons["我的"].exists && !element("我了解，繼續使用").exists else { throw Failure.invalidIdentity }
        } catch { reportFailure() }
    }
    func test07RealLoginListingBatchEntry() {
        executionTimeAllowance = 180
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("listing-batch-account-entry")
            try tapTab("我的")
            try required("刊登好物",scroll:true,kind:.button);try tap("刊登好物")
            checkpoint("listing-batch-header-bounds")
            let title=try required("listing-batch-title")
            let later=try required("稍後繼續",kind:.button)
            guard title.isHittable,app.frame.contains(title.frame),later.isHittable,
                  later.frame.width>=44,later.frame.height>=44,app.frame.contains(later.frame) else{throw Failure.unstableControl}
            try safeScreenshot("qa-listing-batch-header")
            checkpoint("listing-batch-controls")
            for label in ["連續拍照","批次選照片"] {
                let button=try required(label,scroll:true,kind:.button)
                guard button.isEnabled,button.frame.height>=44,button.frame.width>=44,
                      button.frame.minX>=app.frame.minX,button.frame.maxX<=app.frame.maxX else{throw Failure.unstableControl}
            }
            try safeScreenshot("qa-listing-batch")
            try required("商品草稿 0/12",scroll:true)
            try tap("稍後繼續");try required("刊登好物",scroll:true,kind:.button)
            checkpoint("listing-batch-entry-complete")
            app.terminate()
        } catch { reportFailure() }
    }
    func test08RealLoginListingBatchPhotoUpload() {
        executionTimeAllowance = 180
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("listing-photo-account-entry")
            try tapTab("我的")
            try tap("刊登好物")
            try required("listing-batch-title")
            checkpoint("listing-photo-picker-open")
            try tap("批次選照片")
            try safeScreenshot("qa-photo-picker")
            checkpoint("listing-photo-picker-selection")
            // PHPicker runs in a different process: its image elements appear
            // in the diagnostic hierarchy but not in app.images queries.
            // Prior isolated tests can leave other synthetic photos in this
            // private library. Select the blue mug by observed tile pixels.
            let (_, blue) = try syntheticBatchPhotoOffsets(requireOrange: false)
            app.coordinate(withNormalizedOffset: blue).tap()
            checkpoint("listing-photo-picker-selected")
            try safeScreenshot("qa-photo-selected")
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.905, dy: 0.165)).tap()
            checkpoint("listing-photo-private-draft")
            try required("商品草稿 1/12", scroll: true)
            try required("第1件商品照片", scroll: true)
            try required("第1件商品照片預覽已載入", scroll: true)
            try required("AI 尚未對此帳號開放；照片已私密保存，可稍後重試或手動編輯。", scroll: true)
            try safeScreenshot("qa-listing-photo")
            checkpoint("listing-photo-seller-edit")
            try publicText("第1件商品名稱", value: "Native QA Blue Mug")
            checkpoint("listing-photo-save-on-leave")
            try tap("稍後繼續")
            try required("刊登好物")
            checkpoint("listing-photo-reopen")
            try tap("刊登好物")
            try required("listing-batch-title")
            let restored = try publicInputControl("第1件商品名稱")
            guard restored.value as? String == "Native QA Blue Mug" else { throw Failure.invalidIdentity }
            try safeScreenshot("qa-listing-resumed")
            app.terminate()
        } catch { reportFailure() }
    }
    func test09RealLoginListingBatchTwoPhotos() {
        executionTimeAllowance = 180
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("listing-two-account-entry")
            try tapTab("我的")
            try tap("刊登好物")
            try required("listing-batch-title")
            checkpoint("listing-two-picker-open")
            try tap("批次選照片")
            try safeScreenshot("qa-photo-picker")
            let (maybeOrange, blue) = try syntheticBatchPhotoOffsets()
            guard let orange = maybeOrange else { throw Failure.missingControl }
            checkpoint("listing-two-picker-selection")
            app.coordinate(withNormalizedOffset: orange).tap()
            app.coordinate(withNormalizedOffset: blue).tap()
            try safeScreenshot("qa-two-selected")
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.905, dy: 0.165)).tap()
            checkpoint("listing-two-private-drafts")
            try required("商品草稿 2/12", scroll: true)
            try required("第1件商品照片", scroll: true)
            try required("第1件商品照片預覽已載入", scroll: true)
            try required("第2件商品照片", scroll: true)
            try required("第2件商品照片預覽已載入", scroll: true)
            let unavailable = "AI 尚未對此帳號開放；照片已私密保存，可稍後重試或手動編輯。"
            let deadline = Date().addingTimeInterval(30)
            while app.staticTexts.matching(NSPredicate(format: "label == %@", unavailable)).count < 2 && Date() < deadline {
                app.scrollViews.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable })?.swipeUp()
                Thread.sleep(forTimeInterval: 0.25)
            }
            try safeScreenshot("qa-two-listing")
            // React Native may expose both a text wrapper and its child to
            // XCTest. The exact AX count is not the exact card count; the
            // backend separately requires two distinct private records.
            guard app.staticTexts.matching(NSPredicate(format: "label == %@", unavailable)).count >= 2 else { throw Failure.missingControl }
            app.terminate()
        } catch { reportFailure() }
    }
    func test11RealLoginListingBatchAiPhoto() {
        executionTimeAllowance = 230
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("listing-ai-account-entry")
            try tapTab("我的")
            try tap("刊登好物")
            try required("listing-batch-title")
            checkpoint("listing-ai-picker-open")
            try tap("批次選照片")
            try safeScreenshot("qa-photo-picker")
            let (_, blue) = try syntheticBatchPhotoOffsets(requireOrange: false)
            checkpoint("listing-ai-picker-selection")
            app.coordinate(withNormalizedOffset: blue).tap()
            try safeScreenshot("qa-photo-selected")
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.905, dy: 0.165)).tap()
            checkpoint("listing-ai-private-upload")
            try required("商品草稿 1/12", scroll: true)
            try required("第1件商品照片", scroll: true)
            try required("第1件商品照片預覽已載入", scroll: true)
            checkpoint("listing-ai-result-await")
            let deadline = Date().addingTimeInterval(145)
            var completed = false
            repeat {
                let status = element("AI 草稿已完成，請確認")
                if status.exists { completed = true; break }
                app.scrollViews.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable })?.swipeUp()
                Thread.sleep(forTimeInterval: 0.5)
            } while Date() < deadline
            guard completed else { throw Failure.missingControl }
            let price = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "第1件 AI 二手參考價：NT$ ")).firstMatch
            guard price.exists else { throw Failure.missingControl }
            checkpoint("listing-ai-result-visible")
            try safeScreenshot("qa-ai-photo")
            checkpoint("listing-ai-seller-edit")
            let field = try publicInputControl("第1件商品名稱")
            guard let original = field.value as? String, original.contains("杯"), original.count < 70 else { throw Failure.invalidIdentity }
            field.tap()
            field.typeText("NativeQA")
            guard let edited = try publicInputControl("第1件商品名稱").value as? String,
                  edited != original, edited.contains("NativeQA") else { throw Failure.invalidIdentity }
            checkpoint("listing-ai-save-on-leave")
            try tap("稍後繼續")
            try required("刊登好物")
            checkpoint("listing-ai-reopen")
            try tap("刊登好物")
            try required("listing-batch-title")
            guard try publicInputControl("第1件商品名稱").value as? String == edited else { throw Failure.invalidIdentity }
            try safeScreenshot("qa-ai-resumed")
            app.terminate()
        } catch { reportFailure() }
    }
    func test12RealLoginListingBatchTwoAiPhotos() { runTwoAiPhotos(publishOne: false) }
    func test13RealLoginListingBatchTwoAiPublishOne() { runTwoAiPhotos(publishOne: true) }
    private func runTwoAiPhotos(publishOne: Bool) {
        // Two real connector calls are serialized by the private worker and
        // can each take up to 150 seconds without indicating an app failure.
        executionTimeAllowance = publishOne ? 590 : 480
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("listing-two-ai-account-entry")
            try tapTab("我的")
            try tap("刊登好物")
            try required("listing-batch-title")
            try tap("批次選照片")
            try safeScreenshot("qa-photo-picker")
            let (maybeOrange, blue) = try syntheticBatchPhotoOffsets()
            guard let orange = maybeOrange else { throw Failure.missingControl }
            checkpoint("listing-two-ai-picker-selection")
            app.coordinate(withNormalizedOffset: orange).tap()
            app.coordinate(withNormalizedOffset: blue).tap()
            try safeScreenshot("qa-two-selected")
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.905, dy: 0.165)).tap()
            checkpoint("listing-two-ai-private-upload")
            try required("商品草稿 2/12", scroll: true)
            try required("第1件商品照片預覽已載入", scroll: true)
            try required("第2件商品照片預覽已載入", scroll: true)
            checkpoint("listing-two-ai-results-await")
            let firstPrice = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "第1件 AI 二手參考價：NT$ ")).firstMatch
            let secondPrice = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "第2件 AI 二手參考價：NT$ ")).firstMatch
            let deadline = Date().addingTimeInterval(390)
            while !(firstPrice.exists && secondPrice.exists) && Date() < deadline {
                app.scrollViews.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable })?.swipeUp()
                Thread.sleep(forTimeInterval: 0.5)
            }
            guard firstPrice.exists && secondPrice.exists else { throw Failure.missingControl }
            let firstReference = firstPrice.label.components(separatedBy: "NT$ ").last
            let secondReference = secondPrice.label.components(separatedBy: "NT$ ").last
            guard let firstReference, let secondReference, firstReference != secondReference else { throw Failure.invalidIdentity }
            let firstName = element("第1件商品名稱", kind: .textField).value as? String
            let secondName = element("第2件商品名稱", kind: .textField).value as? String
            guard let firstName, let secondName, firstName.contains("燈"), secondName.contains("杯") else { throw Failure.invalidIdentity }
            try safeScreenshot("qa-two-ai-photo")
            checkpoint("listing-two-ai-seller-edit")
            try tap("稍後繼續")
            try required("刊登好物")
            try tap("刊登好物")
            let field = try publicInputControl("第1件商品名稱")
            guard field.value as? String == firstName else { throw Failure.invalidIdentity }
            field.tap()
            field.typeText("NativeQA")
            guard let edited = try publicInputControl("第1件商品名稱").value as? String,
                  edited != firstName, edited.contains("NativeQA") else { throw Failure.invalidIdentity }
            checkpoint("listing-two-ai-save-on-leave")
            try tap("稍後繼續")
            try required("刊登好物")
            try tap("刊登好物")
            try required("商品草稿 2/12", scroll: true)
            guard try publicInputControl("第1件商品名稱").value as? String == edited,
                  try publicInputControl("第2件商品名稱").value as? String == secondName else { throw Failure.invalidIdentity }
            try safeScreenshot("qa-two-ai-resumed")
            if publishOne {
                checkpoint("listing-two-ai-publish-preconditions")
                guard !(try required("刊登已逐件確認的商品（0）", scroll: true, kind: .button)).isEnabled else { throw Failure.invalidIdentity }
                let county = element("縣市", kind: .textField)
                for _ in 0..<12 where !county.isHittable {
                    guard let scroller = app.scrollViews.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable }) else { throw Failure.missingControl }
                    scroller.swipeDown()
                }
                guard county.isHittable else { throw Failure.missingControl }
                try publicText("縣市", value: "台北市")
                try publicText("行政區", value: "中正區")
                try publicText("位置緯度", value: "25.033")
                try publicText("位置經度", value: "121.565")
                // The seller form defaults to in-person handoff. Verify that
                // state instead of toggling it off during publication QA.
                guard element("☑ 可面交", kind: .any).exists else { throw Failure.invalidIdentity }
                try tap("☐ 我確認資料屬實並同意公開照片與約略位置", kind: .any)
                try publicText("第1件售價 TWD", value: "450", replace: true)
                checkpoint("listing-two-ai-publish-confirm-one")
                try tap("☐ 我已逐欄確認第 1 件商品的照片、內容及售價", kind: .any)
                guard try required("刊登已逐件確認的商品（1）", scroll: true, kind: .button).isEnabled else { throw Failure.invalidIdentity }
                checkpoint("listing-two-ai-publish-one")
                try tap("刊登已逐件確認的商品（1）")
                let publishedAlert = app.alerts["商品已刊登"]
                guard publishedAlert.waitForExistence(timeout: 25),
                      publishedAlert.staticTexts["已確認 1 件商品，可在探索地圖查看。"].exists else { throw Failure.missingControl }
                try safeScreenshot("qa-two-ai-published")
                publishedAlert.buttons["OK"].tap()
                let publicCount = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "站內 1 件")).firstMatch
                guard publicCount.waitForExistence(timeout: 25), publicCount.isHittable else { throw Failure.missingControl }
                try tap("切換清單")
                let publishedCard = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "NativeQA")).firstMatch
                guard publishedCard.waitForExistence(timeout: 20), publishedCard.isHittable else { throw Failure.missingControl }
            }
            app.terminate()
        } catch { reportFailure() }
    }
    func test10RealLoginExternalSourceMapAndDetail() {
        executionTimeAllowance = 210
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("external-map-open")
            try tapTab("探索")
            // This is one React Native Text node: its accessibility label is
            // "站內 0 件 · 外部 1 件", not a standalone "外部 1 件" identifier.
            let externalCount = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "外部 1 件")).firstMatch
            guard externalCount.waitForExistence(timeout: 20), externalCount.isHittable else { throw Failure.missingControl }
            try safeScreenshot("qa-external-map")
            checkpoint("external-list-open")
            try tap("切換清單")
            let card = "外部來源商品，Native QA 外部檯燈，來源售價 NT$ 590，新北市板橋區"
            try required(card, scroll: true, kind: .button)
            try safeScreenshot("qa-external-list")
            checkpoint("external-detail-open")
            try tap(card)
            try required("外部來源 · github.com", scroll: true)
            try required("來源售價 NT$ 590", scroll: true)
            let readyPhoto = app.descendants(matching: .any).matching(NSPredicate(
                format: "label == %@ OR label == %@ OR label == %@",
                "來源商品圖片", "來源商品圖片，縮圖已載入", "來源商品圖片，顯示縮圖"
            )).firstMatch
            guard readyPhoto.waitForExistence(timeout: 30), readyPhoto.isHittable else { throw Failure.missingControl }
            try safeScreenshot("qa-external-detail")
            try required("地圖圖釘是行政區中心示意，不是商品或面交的精確位置。售價與原始描述由來源提供，Wishlist.ai 並非此商品賣家；請在原站確認現貨、狀態與交易方式。", scroll: true)
            try required("前往來源網站查看", scroll: true, kind: .button)
            guard !app.buttons["聊聊詢問"].exists else { throw Failure.invalidIdentity }
            try tap("返回探索")
            try tapTab("願望")
            try required("Native QA 外部比對清單", scroll: true)
            try tap("查看清單")
            try required("檯燈", scroll: true)
            try required("最高預算 TWD 600", scroll: true)
            try tap("查附近符合商品")
            checkpoint("external-wish-map-open")
            let wishBanner = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "符合所選願望")).firstMatch
            guard wishBanner.waitForExistence(timeout: 20) else { throw Failure.missingControl }
            guard externalCount.waitForExistence(timeout: 20), externalCount.isHittable else { throw Failure.missingControl }
            try tap("比對說明")
            try required("自己刊登的商品會標為配對預覽，不是買家推薦；圖片不直接比對。站內本頁評分排序；外部來源依文字及可比較的台幣預算篩出候選，請到來源核對型號、庫存與真偽。")
            try tap("收合說明")
            try safeScreenshot("qa-external-wish-map")
            checkpoint("external-wish-list-open")
            try tap("切換清單")
            try required(card, scroll: true, kind: .button)
            try safeScreenshot("qa-external-wish-list")
            app.terminate()
        } catch { reportFailure() }
    }
    func test14RealLoginMyListingsVisual() {
        executionTimeAllowance = 180
        do {
            try prepare()
            let largeType = ProcessInfo.processInfo.environment["NATIVE_QA_CONTENT_SIZE"] == "accessibility-large"
            let visualMug = ProcessInfo.processInfo.environment["NATIVE_QA_VISUAL_FIXTURE"] == "visual-mug"
            try loginBuyerAndRequireTabs()
            checkpoint("my-listings-account-entry")
            try tapTab("我的")
            checkpoint("my-listings-account-visible")
            try required("我的商品 · 閱覽與管理", scroll: true, kind: .button)
            if visualMug { try required("購買與訂閱操作暫停") }
            try safeScreenshot("qa-account")
            checkpoint("my-listings-open")
            try tap("我的商品 · 閱覽與管理")
            checkpoint("my-listings-card")
            try required("我的商品")
            try required(visualMug ? "深藍色陶瓷馬克杯" : "Native QA Switch OLED", scroll: true)
            try required(visualMug ? "NT$ 50" : "NT$ 7,500", scroll: true)
            checkpoint(largeType ? "my-listings-large-type-actions" : "my-listings-four-actions")
            let actionFrames = try ["查看詳情", "編輯資訊", "標記售出", "延長期限"].map { label in
                let control = try required(label, scroll: largeType, kind: .button)
                guard control.isHittable && control.frame.height >= 44 else { throw Failure.invalidIdentity }
                return control.frame
            }
            guard largeType || actionFrames.allSatisfy({ abs($0.midY - actionFrames[0].midY) <= 1 })
            else { throw Failure.invalidIdentity }
            try safeScreenshot("qa-my-listings")
            checkpoint("my-listings-edit-open")
            try tap("編輯資訊")
            if largeType { try safeScreenshot("qa-my-listings-edit-opening") }
            if largeType {
                try requiredWithFineVerticalScroll("編輯商品名稱")
                try requiredWithFineVerticalScroll("編輯商品售價，新臺幣")
            } else {
                try required("編輯商品名稱", scroll: true)
                try required("編輯商品售價，新臺幣", scroll: true)
            }
            try safeScreenshot("qa-my-listings-edit")
            if visualMug {
                checkpoint("my-listings-marketing-entry-search")
                let previewStart = app.coordinate(withNormalizedOffset: CGVector(dx: 0.90, dy: 0.76))
                let previewEnd = app.coordinate(withNormalizedOffset: CGVector(dx: 0.90, dy: 0.49))
                previewStart.press(forDuration: 0.05, thenDragTo: previewEnd)
                try safeScreenshot("qa-my-listings-marketing-entry")
                let entry = try requiredWithModalGutterScroll("開啟行銷小助手 Beta")
                let entryFrame = entry.frame
                app.coordinate(withNormalizedOffset: CGVector(dx: entryFrame.midX / app.frame.width,
                    dy: entryFrame.midY / app.frame.height)).tap()
                checkpoint("my-listings-marketing-open")
                try requiredWithModalGutterScroll("生成四張行銷圖")
                try safeScreenshot("qa-my-listings-marketing-open")
            }
            app.terminate()
        } catch { reportFailure() }
    }
    func test15RealLoginHomeVisual() {
        executionTimeAllowance = 180
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("home-visual-three-matches")
            try required("所有願望吻合的商品")
            let score = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "吻合 73 分")).firstMatch
            guard score.waitForExistence(timeout: 35), score.isHittable else { throw Failure.missingControl }
            try required("二手深藍色陶瓷馬克杯", kind: .staticText)
            try required("NT$ 50", kind: .staticText)
            try safeScreenshot("qa-home-visual-collapsed")
            checkpoint("home-visual-expand")
            try tap("深藍色陶瓷馬克杯共有3件吻合商品，查看全部")
            try required("深藍陶瓷馬克杯（二手）", scroll: true, kind: .staticText)
            try required("深藍色陶瓷杯", scroll: true, kind: .staticText)
            try safeScreenshot("qa-home-visual-expanded")
            checkpoint("home-visual-map-entry")
            try required("尋找深藍色陶瓷馬克杯的符合商品", scroll: true, kind: .button)
            try safeScreenshot("qa-home-visual-scrolled")
            app.terminate()
        } catch { reportFailure() }
    }
    func test16RealLoginGoldenWishTransitions() {
        executionTimeAllowance = 180
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("golden-wish-cards")
            try tapTab("願望")
            try tap("查看清單")
            try required("尋找符合商品", scroll: true)
            try safeScreenshot("qa-golden-wish-cards")
            checkpoint("golden-more-to-editor")
            try tap("深藍色陶瓷馬克杯的更多操作")
            try tap("編輯願望")
            let close = try required("關閉編輯", scroll: true, kind: .button)
            guard close.isHittable, close.frame.height >= 44 else { throw Failure.unstableControl }
            try required("願望名稱")
            try safeScreenshot("qa-golden-wish-editor")
            checkpoint("golden-currency-modal")
            try tap("TWD · 選擇幣別")
            try required("選擇預算幣別")
            try safeScreenshot("qa-golden-wish-currency")
            try tap("USD")
            try required("USD · 選擇幣別", scroll: true)
            try tap("關閉編輯")
            try required("尋找符合商品", scroll: true)
            checkpoint("golden-manual-editor")
            try tap("新增願望")
            try tap("手動輸入", kind: .any)
            try required("願望名稱")
            try required("關閉編輯", kind: .button)
            try tap("關閉編輯")
            try required("尋找符合商品", scroll: true)
            app.terminate()
        } catch { reportFailure() }
    }

    func test17RealLoginGoldenDiscoveryAndDetail() {
        executionTimeAllowance = 180
        do {
            try prepare()
            try loginBuyerAndRequireTabs()
            checkpoint("golden-discovery-list")
            try tapTab("探索")
            try required("3 筆商品與來源", scroll: true)
            try safeScreenshot("qa-golden-discovery-list")
            try tap("搜尋商品")
            try required("3 筆商品與來源", scroll: true)
            checkpoint("golden-discovery-detail")
            try required("查看商品：二手深藍色陶瓷馬克杯", scroll: true, kind: .button)
            try tap("查看商品：二手深藍色陶瓷馬克杯")
            try required("商品詳情")
            let contact = try required("聊聊詢問", kind: .button)
            guard contact.isHittable, contact.frame.height >= 44 else { throw Failure.unstableControl }
            try safeScreenshot("qa-golden-discovery-detail")
            try tap("返回探索")
            checkpoint("golden-discovery-map")
            try required("切換地圖瀏覽", scroll: true, kind: .any)
            try tap("切換地圖瀏覽", kind: .any)
            try required("地圖上 3 件商品")
            try safeScreenshot("qa-golden-discovery-map")
            try tap("商品列表", kind: .any)
            try required("3 筆商品與來源", scroll: true)
            checkpoint("golden-discovery-complete")
            app.terminate()
        } catch { reportFailure() }
    }

    private let motionOriginalKey = "wishlistGoldenStackMotion19"
    private func osMotionSwitch() throws -> XCUIElement {
        let settings = XCUIApplication(bundleIdentifier: "com.apple.Preferences")
        settings.activate()
        for _ in 0..<12 {
            for label in ["Reduce Motion", "減少動態效果"] {
                let control = settings.switches.matching(identifier: label).firstMatch
                if control.exists && control.isHittable { return control }
            }
            var navigated = false
            for label in ["Motion", "動態效果", "Accessibility", "輔助使用"] {
                let cell = settings.cells.containing(.staticText, identifier: label).firstMatch
                if cell.exists && cell.isHittable { cell.tap(); navigated = true; break }
            }
            if !navigated {
                let back = settings.navigationBars.buttons.matching(identifier: "Settings").firstMatch
                if back.exists && back.isHittable { back.tap() } else { settings.swipeUp() }
            }
        }
        throw Failure.missingControl
    }
    private func setOsMotion(_ control:XCUIElement,to desired:String) throws {
        guard ["0","1"].contains(desired),control.isHittable,control.isEnabled else {throw Failure.invalidIdentity}
        if control.value as? String != desired {
            // Settings exposes the complete row as a Switch. Tap its trailing
            // toggle region once, then wait for the actual acknowledged value.
            control.coordinate(withNormalizedOffset:CGVector(dx:0.90,dy:0.5)).tap()
        }
        let deadline=Date().addingTimeInterval(3)
        var stable=0
        repeat {stable=control.value as? String == desired ? stable+1:0;if stable>=3{return};Thread.sleep(forTimeInterval:0.12)} while Date()<deadline
        throw Failure.unstableControl
    }
    private func restoreOsMotion() throws {
        guard let original = UserDefaults.standard.string(forKey: motionOriginalKey) else { return }
        let control = try osMotionSwitch()
        try setOsMotion(control,to:original)
        UserDefaults.standard.removeObject(forKey: motionOriginalKey)
        UserDefaults.standard.synchronize()
        app.activate()
        checkpoint("map-motion-os-setting-restored")
    }
    private func stackBlankPoint() throws -> CGPoint {
        let frame=element("discovery-map-frame"),safe=CGRect(x:app.frame.minX,y:app.frame.minY+68,width:app.frame.width,height:app.frame.height-168)
        let area=frame.frame.intersection(safe)
        guard frame.exists,area.width>100,area.height>100 else{throw Failure.unstableControl}
        let tiles=app.buttons.allElementsBoundByIndex.filter{$0.label.hasPrefix("選取商品：")}.map{$0.frame.insetBy(dx:-3,dy:-3)}
        var y=area.maxY-14
        while y>area.minY+14 {var x=area.maxX-14;while x>area.minX+14 {let point=CGPoint(x:x,y:y);if !tiles.contains(where:{$0.contains(point)}){return point};x-=16};y-=16}
        throw Failure.missingControl
    }
    private func stackCoordinate(_ point:CGPoint) -> XCUICoordinate {app.coordinate(withNormalizedOffset:CGVector(dx:0,dy:0)).withOffset(CGVector(dx:point.x-app.frame.minX,dy:point.y-app.frame.minY))}
    private func auditStackBlankAndOsMotion() throws {
        guard let identifier=mapTitleStacks.values.first else{throw Failure.missingControl}
        checkpoint("map-stack-blank-drag");try openMapStack(identifier);let point=try stackBlankPoint(),canvas=element("discovery-map-scroll")
        stackCoordinate(point).press(forDuration:0.05,thenDragTo:stackCoordinate(CGPoint(x:point.x,y:max(app.frame.minY+90,point.y-64))))
        try safeScreenshot("qa-map-stack-drag");guard canvas.exists else{throw Failure.unstableControl}
        let blank=try stackBlankPoint();stackCoordinate(blank).tap();let until=Date().addingTimeInterval(5)
        while mapStacks().isEmpty && Date()<until{Thread.sleep(forTimeInterval:0.1)}
        guard !mapStacks().isEmpty,!element("discovery-map-scroll").exists else{throw Failure.unstableControl}
        try safeScreenshot("qa-map-stack-blank-collapsed")
        try openMapStack(identifier);checkpoint("map-stack-real-os-reduced")
        do {
            let control=try osMotionSwitch();guard let original=control.value as? String,["0","1"].contains(original) else{throw Failure.invalidIdentity}
            UserDefaults.standard.set(original,forKey:motionOriginalKey);UserDefaults.standard.synchronize();try setOsMotion(control,to:"1");app.activate()
            try required("地圖來源與排列說明",scroll:true,kind:.button);try tap("地圖來源與排列說明")
            let replay=element("慢速重播排列",kind:.button);guard replay.exists,!replay.isEnabled else{throw Failure.unstableControl}
            try safeScreenshot("qa-map-stack-os-reduced");checkpoint("map-stack-close-after-os-reduced");try tap("關閉地圖說明");try closeMapStack();try restoreOsMotion()
        }catch{let prior=stage;try restoreOsMotion();checkpoint(prior);throw error}
        checkpoint("map-stack-gesture-motion-complete")
    }
    func test21RestoreOsMotionIfInterrupted() {executionTimeAllowance=90;do{try prepare();try restoreOsMotion()}catch{XCTFail("QA motion preference restoration failed")}}

    private var mapTitleStacks: [String:String] = [:]
    private func mapStacks() -> [XCUIElement] {
        app.buttons.matching(NSPredicate(format:"identifier BEGINSWITH %@", "discovery-map-stack:")).allElementsBoundByIndex
    }
    private func openMapStack(_ identifier:String) throws {
        try required("底圖：OpenFreeMap · © OpenStreetMap contributors",scroll:true)
        let stack=app.buttons.matching(identifier:identifier).firstMatch
        guard stack.waitForExistence(timeout:20),stack.isHittable,stack.frame.height>=48 else{throw Failure.unstableControl}
        stack.tap()
        guard element("discovery-map-scroll").waitForExistence(timeout:5) else{throw Failure.missingControl}
    }
    private func closeMapStack() throws {
        try required("收合商品",scroll:true,kind:.button);try tap("收合商品")
        try required("底圖：OpenFreeMap · © OpenStreetMap contributors",scroll:true)
        let deadline=Date().addingTimeInterval(5)
        while mapStacks().isEmpty && Date()<deadline{Thread.sleep(forTimeInterval:0.1)}
        guard !mapStacks().isEmpty,!element("查看商品詳情",kind:.button).exists else{throw Failure.unstableControl}
    }
    private func auditMapStacks() throws {
        try required("底圖：OpenFreeMap · © OpenStreetMap contributors",scroll:true)
        let deadline=Date().addingTimeInterval(20)
        while mapStacks().isEmpty && Date()<deadline{Thread.sleep(forTimeInterval:0.1)}
        guard !element("discovery-map-scroll").exists else{throw Failure.unstableControl}
        checkpoint("map-stack-membership-inventory")
        let pattern=try NSRegularExpression(pattern:"展開附近 ([0-9,]+) 件商品")
        let stacks=mapStacks().map{element -> (String,Int) in
            let label=element.label,range=NSRange(label.startIndex...,in:label)
            guard let match=pattern.firstMatch(in:label,range:range),let digits=Range(match.range(at:1),in:label),let count=Int(label[digits].replacingOccurrences(of:",",with:"")) else{return (element.identifier,0)}
            checkpoint("map-stack-count-"+String(count));return (element.identifier,count)
        }
        try safeScreenshot("qa-map-default-collapsed")
        checkpoint("map-stacks-total-"+String(stacks.reduce(0,{$0+$1.1})))
        guard stacks.reduce(0,{$0+$1.1})==36 else{throw Failure.unstableControl}
        for (identifier,count) in stacks {
            checkpoint("map-stack-open-and-select")
            try openMapStack(identifier);let canvas=element("discovery-map-scroll");var selected=0
            for _ in 0..<40 {
                for i in 1...36 {
                    let name=i<=9 ? "Samsung Galaxy Buds3":i<=18 ? "陶瓷馬克杯":i<=27 ? "童書繪本":"棉質襯衫"
                    let title=String(format:"地圖驗收 %02d %@",i,name),label="選取商品："+title,control=element(label,kind:.button)
                    if mapTitleStacks[title]==nil && control.exists && control.isHittable && control.frame.height>=48 {
                        try tap(label);let until=Date().addingTimeInterval(3)
                        while !element(label,kind:.button).isSelected && Date()<until{Thread.sleep(forTimeInterval:0.1)}
                        guard element(label,kind:.button).isSelected else{throw Failure.unstableControl}
                        mapTitleStacks[title]=identifier;selected+=1
                    }
                }
                if selected==count{break}
                canvas.swipeUp(velocity:.slow)
            }
            guard selected==count else{throw Failure.unstableControl}
            try closeMapStack()
        }
        guard mapTitleStacks.count==36 else{throw Failure.unstableControl}
    }

    func test20RealLoginMapStackGestures() {
        executionTimeAllowance=110
        do {
            try prepare();try loginBuyerAndRequireTabs();try tapTab("探索");try required("39 筆商品與來源",scroll:true)
            try publicText("搜尋商品名稱與說明",value:"地圖驗收");try required("36 筆商品與來源",scroll:true);try tap("切換地圖瀏覽",kind:.any);try required("地圖上 36 件商品",scroll:true)
            try required("底圖：OpenFreeMap · © OpenStreetMap contributors",scroll:true);let until=Date().addingTimeInterval(15)
            while mapStacks().isEmpty && Date()<until{Thread.sleep(forTimeInterval:0.1)}
            guard let first=mapStacks().first,!element("discovery-map-scroll").exists else{throw Failure.unstableControl}
            mapTitleStacks["gesture-target"]=first.identifier;try safeScreenshot("qa-map-default-collapsed");try auditStackBlankAndOsMotion();app.terminate()
        }catch{reportFailure()}
    }

    func test18RealLoginGoldenMapAndPrice() {
        executionTimeAllowance = 420
        do {
            try prepare();try loginBuyerAndRequireTabs();try tapTab("探索");try required("39 筆商品與來源",scroll:true)
            checkpoint("map-original-price-card")
            try publicText("搜尋商品名稱與說明",value:"地圖驗收 01 Samsung Galaxy Buds3")
            try required("1 筆商品與來源",scroll:true)
            let fold="約參考原價 5 折，查看參考原價與來源"
            try required(fold,scroll:true,kind:.button);try safeScreenshot("qa-map-price-card");try tap(fold)
            try required("參考原價：NT$ 4,990");try required("原廠建議售價");try required("原價資料期間：2025-04",scroll:true)
            try safeScreenshot("qa-map-price-source");try tap("關閉原價參考")
            try required("查看商品：地圖驗收 01 Samsung Galaxy Buds3",scroll:true,kind:.button);try tap("查看商品：地圖驗收 01 Samsung Galaxy Buds3")
            try required("商品詳情");try required(fold,scroll:true,kind:.button);try tap(fold);try required("參考原價：NT$ 4,990");try safeScreenshot("qa-map-price-detail");try tap("關閉原價參考");try tap("返回探索")
            checkpoint("map-thirty-six-selectors")
            try required("清除搜尋文字",scroll:true,kind:.button);try tap("清除搜尋文字");try publicText("搜尋商品名稱與說明",value:"地圖驗收");try required("36 筆商品與來源",scroll:true)
            try tap("切換地圖瀏覽",kind:.any);try required("地圖上 36 件商品",scroll:true)
            checkpoint("map-information-accessible")
            try required("地圖來源與排列說明",scroll:true,kind:.button);try tap("地圖來源與排列說明")
            let closeInfo=try required("關閉地圖說明",kind:.button)
            guard closeInfo.isHittable,closeInfo.frame.width>=44,closeInfo.frame.height>=44,app.frame.contains(closeInfo.frame) else{throw Failure.unstableControl}
            try safeScreenshot("qa-map-information");try tap("關閉地圖說明")
            try required("底圖：OpenFreeMap · © OpenStreetMap contributors",scroll:true)
            try auditMapStacks()
            guard let finalStack=mapTitleStacks["地圖驗收 36 棉質襯衫"] else{throw Failure.missingControl}
            try openMapStack(finalStack)
            let finalLabel="選取商品：地圖驗收 36 棉質襯衫"
            try required(finalLabel,scroll:true,kind:.button);try tap(finalLabel)
            try safeScreenshot("qa-map-thirty-six")
            checkpoint("map-wishlist-add-remove")
            let title="地圖驗收 36 棉質襯衫",add="加入願望清單："+title,remove="已加入願望，移除："+title
            try required(add,scroll:true,kind:.button);try tap(add)
            checkpoint("map-wishlist-choice-open")
            try safeScreenshot("qa-map-wishlist-choice")
            try selectWishlistChoice("第二份地圖願望")
            checkpoint("map-wishlist-second-list-selected")
            try tap("確認加入")
            guard element("關閉願望選擇",kind:.button).waitForNonExistence(timeout:5) else{throw Failure.unstableControl}
            try required(remove,scroll:true,kind:.button)
            checkpoint("map-wishlist-server-readback")
            try tapTab("首頁");try tapTab("探索");try required("39 筆商品與來源",scroll:true)
            try publicText("搜尋商品名稱與說明",value:"地圖驗收");try required("36 筆商品與來源",scroll:true);try tap("切換地圖瀏覽",kind:.any)
            try required("底圖：OpenFreeMap · © OpenStreetMap contributors",scroll:true)
            try openMapStack(finalStack)
            let lastLabel="選取商品："+title
            for _ in 0..<24 {let control=element(lastLabel,kind:.button);if control.exists&&control.isHittable&&control.frame.height>=48 {break};scrollToward(control,in:element("discovery-map-scroll"))}
            try required(lastLabel,kind:.button);try tap(lastLabel);try required(remove,scroll:true,kind:.button);try safeScreenshot("qa-map-wishlist-saved")
            try tap(remove);try required("確認移除",scroll:true,kind:.button);try tap("確認移除")
            guard element("關閉願望選擇",kind:.button).waitForNonExistence(timeout:5) else{throw Failure.unstableControl}
            try required(add,scroll:true,kind:.button)
            checkpoint("batch-private-draft-removal")
            try tapTab("我的");try required("刊登好物",scroll:true,kind:.button);try tap("刊登好物")
            try required("商品草稿 3/12",scroll:true);try required("移除第1件草稿與照片",scroll:true,kind:.button);try tap("移除第1件草稿與照片")
            try required("移除這件草稿？");try safeScreenshot("qa-batch-draft-confirm");try tap("保留草稿")
            try required("商品草稿 3/12",scroll:true)
            for remaining in (0...2).reversed(){
                try required("移除第1件草稿與照片",scroll:true,kind:.button);try tap("移除第1件草稿與照片");try tap("移除草稿與照片")
                try required("商品草稿 \(remaining)/12",scroll:true)
            }
            try safeScreenshot("qa-batch-draft-empty");try tap("稍後繼續");try required("刊登好物",scroll:true,kind:.button);try tap("刊登好物");try required("商品草稿 0/12",scroll:true);try safeScreenshot("qa-batch-draft-reopened")
            checkpoint("map-acceptance-complete");app.terminate()
        } catch {reportFailure()}
    }

}
