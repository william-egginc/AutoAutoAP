import Foundation

// A tiny stand-in for XCTest, ONLY for run-logic-check.sh on a Mac without Xcode (Command Line Tools have no XCTest). Xcode builds never use it.
var failures = 0
class XCTestCase { required init() {} }
struct XCTSkipStub: Error {}
func report(_ m: String, _ file: StaticString, _ line: UInt) { failures += 1; print("FAIL \(file):\(line) \(m)") }
func XCTAssertEqual<T: Equatable>(_ a: @autoclosure () -> T, _ b: @autoclosure () -> T, _ m: @autoclosure () -> String = "", file: StaticString = #filePath, line: UInt = #line) {
    let x = a(), y = b(); if x != y { report("\(x) != \(y) \(m())", file, line) }
}
func XCTAssertLessThan(_ a: @autoclosure () -> Int, _ b: @autoclosure () -> Int, _ m: @autoclosure () -> String = "", file: StaticString = #filePath, line: UInt = #line) { if !(a() < b()) { report("\(a()) not < \(b()) \(m())", file, line) } }
func XCTAssertEqual(_ a: @autoclosure () -> Double, _ b: @autoclosure () -> Double, accuracy: Double, _ m: @autoclosure () -> String = "", file: StaticString = #filePath, line: UInt = #line) { if abs(a() - b()) > accuracy { report("\(a()) != \(b()) \(m())", file, line) } }
func XCTAssertTrue(_ a: @autoclosure () -> Bool, _ m: @autoclosure () -> String = "", file: StaticString = #filePath, line: UInt = #line) { if !a() { report("not true \(m())", file, line) } }
func XCTAssertFalse(_ a: @autoclosure () -> Bool, _ m: @autoclosure () -> String = "", file: StaticString = #filePath, line: UInt = #line) { if a() { report("not false \(m())", file, line) } }
func XCTAssertNil(_ a: @autoclosure () -> Any?, _ m: @autoclosure () -> String = "", file: StaticString = #filePath, line: UInt = #line) { if a() != nil { report("not nil \(m())", file, line) } }
func XCTUnwrap<T>(_ a: @autoclosure () -> T?, file: StaticString = #filePath, line: UInt = #line) throws -> T {
    guard let v = a() else { report("nil unwrapped", file, line); throw XCTSkipStub() }
    return v
}
func XCTAssertNotNil(_ a: @autoclosure () -> Any?, _ m: @autoclosure () -> String = "", file: StaticString = #filePath, line: UInt = #line) { if a() == nil { report("is nil \(m())", file, line) } }
func XCTAssertGreaterThan(_ a: @autoclosure () -> Double, _ b: @autoclosure () -> Double, _ m: @autoclosure () -> String = "", file: StaticString = #filePath, line: UInt = #line) { if !(a() > b()) { report("\(a()) not > \(b()) \(m())", file, line) } }
func XCTFail(_ m: String = "", file: StaticString = #filePath, line: UInt = #line) { report("XCTFail \(m)", file, line) }
