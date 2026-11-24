import XCTest
@testable import App

final class VaakTests: XCTestCase {
    func testSpeechLocales() {
        let indian: Set<String> = ["en-IN", "hi-IN"]
        XCTAssertEqual(VaakSpeech.localeIdentifier(for: "en", supported: indian), "en-IN")
        XCTAssertEqual(VaakSpeech.localeIdentifier(for: "hi", supported: indian), "hi-IN")
        XCTAssertEqual(VaakSpeech.localeIdentifier(for: "auto", supported: indian), "en-IN")
        XCTAssertNil(VaakSpeech.localeIdentifier(for: "ta", supported: indian))
        XCTAssertEqual(VaakSpeech.localeIdentifier(for: "ta", supported: ["ta_IN"]), "ta-IN")
    }

    func testExportFilename() {
        XCTAssertEqual(VaakExport.safeFilename("RAG / launch?.md", format: "md"), "RAG - launch-.md")
        XCTAssertEqual(VaakExport.safeFilename("notes.pdf", format: "pdf"), "notes.pdf")
        XCTAssertEqual(VaakExport.safeFilename("   ", format: "txt"), "Vaak notes.txt")
    }

    func testPdfHeader() {
        let data = VaakExport.pdfData(from: "Hello from Vaak\nA second line")
        XCTAssertTrue(data.starts(with: Data("%PDF".utf8)))
        XCTAssertGreaterThan(data.count, 80)
    }
}
