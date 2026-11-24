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
        let start = app.buttons["Start recording"]
        XCTAssertTrue(start.waitForExistence(timeout: 15), "Record screen did not show the microphone")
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
        let timer = app.staticTexts.matching(NSPredicate(format: "label CONTAINS '60:00'")).firstMatch
        XCTAssertTrue(timer.waitForExistence(timeout: 20), "Recording timer did not start")
        sleep(1)
        saveShot("02-recording")

        app.buttons["Stop recording"].tap()
        let home = app.buttons["Vaak home"]
        XCTAssertTrue(home.waitForExistence(timeout: 8))
        home.tap()

        let meeting = app.buttons["RAG launch sync"]
        XCTAssertTrue(meeting.waitForExistence(timeout: 20), "Sample meeting was not on the home screen")
        meeting.tap()
        let line = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Priya'")).firstMatch
        XCTAssertTrue(line.waitForExistence(timeout: 15), "Sample transcript did not appear")
        saveShot("03-transcript")

        app.buttons["Share"].tap()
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

        app.buttons["Settings"].tap()
        let title = app.staticTexts["Settings"]
        XCTAssertTrue(title.waitForExistence(timeout: 8), "Settings did not open")
        saveShot("05-settings")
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
