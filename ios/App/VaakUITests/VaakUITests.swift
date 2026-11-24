import ImageIO
import XCTest

final class VaakUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func testWalkthrough() throws {
        let app = XCUIApplication()
        // The CI Mac has no microphone, so the simulator build records generated
        // input instead (see VaakRecorder.useSimulatedMicrophone).
        app.launchArguments += ["-VaakSimulatedMicrophone"]
        app.launch()

        addUIInterruptionMonitor(withDescription: "permissions") { alert in
            for label in ["Allow", "Allow While Using App", "OK"] {
                let button = alert.buttons[label]
                if button.exists {
                    button.tap()
                    return true
                }
            }
            return false
        }

        // Wait for the web app to load before looking for the welcome banner;
        // on a cold simulator the WebView can take 20 seconds or more.
        let record = app.buttons["Record"]
        XCTAssertTrue(record.waitForExistence(timeout: 40), "Home did not show the Record button")

        let gotIt = element(app, "Got it")
        if gotIt.waitForExistence(timeout: 5) {
            gotIt.tap()
            XCTAssertTrue(gotIt.waitForNonExistence(timeout: 5), "The welcome banner did not close")
        }

        let sample = element(app, "RAG launch sync")
        XCTAssertTrue(sample.waitForExistence(timeout: 20), "Sample meeting was not on the home screen")
        saveShot("01-home")

        record.tap()
        let start = element(app, "Start recording")
        if !start.waitForExistence(timeout: 15) {
            saveShot("fail-record-screen")
            print("VAAK-A11Y-TREE\n" + app.debugDescription)
        }
        XCTAssertTrue(start.exists, "Record screen did not show the microphone")
        start.tap()
        allowSystemAlert()

        let timer = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Recording timer' OR label CONTAINS '/ 60:00' OR value CONTAINS '/ 60:00'")).firstMatch
        if !timer.waitForExistence(timeout: 20) {
            saveShot("fail-recording")
            print("VAAK-A11Y-TREE\n" + app.debugDescription)
        }
        XCTAssertTrue(timer.exists, "Recording timer did not start")
        XCTAssertEqual(app.state, .runningForeground, "Vaak stopped while recording")
        sleep(2)
        saveShot("02-recording")

        element(app, "Stop recording").tap()
        // Let the take finish before leaving the screen, so a late result does
        // not navigate away in the middle of the next steps.
        let idle = NSPredicate(format: "exists == true AND enabled == true")
        expectation(for: idle, evaluatedWith: element(app, "Start recording"))
        waitForExpectations(timeout: 30)

        let home = element(app, "Vaak home")
        XCTAssertTrue(home.waitForExistence(timeout: 8))
        home.tap()

        let meeting = element(app, "RAG launch sync")
        XCTAssertTrue(meeting.waitForExistence(timeout: 20), "Sample meeting was not on the home screen")
        meeting.tap()
        let line = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Priya' OR value CONTAINS 'Priya'")).firstMatch
        XCTAssertTrue(line.waitForExistence(timeout: 15), "Sample transcript did not appear")
        saveShot("03-transcript")

        element(app, "Share").tap()
        // The meeting page has its own "Copy" button, so look for parts that
        // only the system share sheet has.
        let activity = app.descendants(matching: .any).matching(identifier: "ActivityListView").firstMatch
        let saveToFiles = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Save to Files'")).firstMatch
        let sheet = activity.waitForExistence(timeout: 10) || saveToFiles.waitForExistence(timeout: 3)
        if !sheet {
            print("VAAK-A11Y-TREE\n" + app.debugDescription)
        }
        XCTAssertTrue(sheet, "Export share sheet did not appear")
        saveShot("04-export")
        let close = app.buttons["Close"]
        if close.exists {
            close.tap()
        } else {
            app.swipeDown()
        }
        XCTAssertTrue(activity.waitForNonExistence(timeout: 8) || !saveToFiles.exists, "Share sheet did not close")

        element(app, "Settings").tap()
        let title = app.staticTexts["Settings"]
        let dialogClose = app.buttons["Close"]
        XCTAssertTrue(title.waitForExistence(timeout: 8) || dialogClose.waitForExistence(timeout: 2), "Settings did not open")
        saveShot("05-settings")
    }

    /// Taps through a system permission prompt (microphone, speech, notifications) if one is up.
    private func allowSystemAlert() {
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let alert = springboard.alerts.firstMatch
        guard alert.waitForExistence(timeout: 3) else { return }
        for label in ["Allow", "Allow While Using App", "OK"] {
            let button = alert.buttons[label]
            if button.exists {
                button.tap()
                return
            }
        }
    }

    private func element(_ app: XCUIApplication, _ label: String) -> XCUIElement {
        let button = app.buttons[label]
        if button.waitForExistence(timeout: 2) {
            return button
        }
        let predicate = NSPredicate(format: "label ==[c] %@ OR identifier ==[c] %@", label, label)
        return app.descendants(matching: .any).matching(predicate).firstMatch
    }

    private func saveShot(_ name: String) {
        let shot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)

        let data = shot.pngRepresentation
        guard
            let source = CGImageSourceCreateWithData(data as CFData, nil),
            let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
            let width = props[kCGImagePropertyPixelWidth] as? Int,
            let height = props[kCGImagePropertyPixelHeight] as? Int
        else {
            XCTFail("Could not read \(name)")
            return
        }
        XCTAssertEqual(width, 1320, "\(name) width")
        XCTAssertEqual(height, 2868, "\(name) height")

        let directory = screenDirectory()
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try? data.write(to: directory.appendingPathComponent("\(name).png"))
    }

    private func screenDirectory() -> URL {
        if let raw = ProcessInfo.processInfo.environment["VAAK_SCREEN_DIR"], !raw.isEmpty {
            return URL(fileURLWithPath: raw, isDirectory: true)
        }
        return URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("build/ios-screens", isDirectory: true)
    }
}
