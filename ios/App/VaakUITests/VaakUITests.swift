import ImageIO
import XCTest

final class VaakUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func testWalkthrough() throws {
        let app = XCUIApplication()
        app.launch()

        let gotIt = app.buttons["Got it"]
        if gotIt.waitForExistence(timeout: 8) {
            gotIt.tap()
        }

        let record = app.buttons["Record"]
        XCTAssertTrue(record.waitForExistence(timeout: 25), "Home did not show the Record button")
        saveShot("01-home")

        record.tap()
        let start = element(app, "Start recording")
        if !start.waitForExistence(timeout: 15) {
            saveShot("fail-record-screen")
            print("VAAK-A11Y-TREE\n" + app.debugDescription)
        }
        XCTAssertTrue(start.exists, "Record screen did not show the microphone")
        addUIInterruptionMonitor(withDescription: "permissions") { alert in
            let allow = alert.buttons["Allow"]
            if allow.exists {
                allow.tap()
                return true
            }
            let ok = alert.buttons["OK"]
            if ok.exists {
                ok.tap()
                return true
            }
            return false
        }
        start.tap()
        app.tap()
        let timer = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS '60:00' OR label CONTAINS 'Recording timer' OR value CONTAINS '60:00'")).firstMatch
        XCTAssertTrue(timer.waitForExistence(timeout: 20), "Recording timer did not start")
        sleep(1)
        saveShot("02-recording")

        element(app, "Stop recording").tap()
        let home = element(app, "Vaak home")
        XCTAssertTrue(home.waitForExistence(timeout: 8))
        home.tap()

        let meeting = app.staticTexts["RAG launch sync"]
        XCTAssertTrue(meeting.waitForExistence(timeout: 20), "Sample meeting was not on the home screen")
        meeting.tap()
        let line = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Priya' OR value CONTAINS 'Priya'")).firstMatch
        XCTAssertTrue(line.waitForExistence(timeout: 15), "Sample transcript did not appear")
        saveShot("03-transcript")

        element(app, "Share").tap()
        let copy = app.buttons["Copy"]
        let saveToFiles = app.buttons["Save to Files"]
        let activity = app.otherElements["ActivityListView"]
        let sheet = copy.waitForExistence(timeout: 8) || saveToFiles.waitForExistence(timeout: 2) || activity.waitForExistence(timeout: 2)
        XCTAssertTrue(sheet, "Export share sheet did not appear")
        saveShot("04-export")
        if app.buttons["Close"].exists {
            app.buttons["Close"].tap()
        } else {
            app.swipeDown()
        }

        element(app, "Settings").tap()
        let title = app.staticTexts["Settings"]
        XCTAssertTrue(title.waitForExistence(timeout: 8), "Settings did not open")
        saveShot("05-settings")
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
