import XCTest

final class DeviceUITests: XCTestCase {
  private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

  private func shot(_ name: String) {
    let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  private func tree(_ label: String) {
    let attachment = XCTAttachment(string: safari.debugDescription)
    attachment.name = label
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  private func waitForTime(_ time: String, slider: XCUIElement) {
    let matches = NSPredicate(format: "value CONTAINS %@", "已播放 \(time) 秒")
    XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: matches, object: slider)], timeout: 5),
                   .completed, "Expected \(time), available: \(slider.value ?? "?")")
  }

  private func timeOf(_ slider: XCUIElement) -> Double {
    let label = String(describing: slider.value ?? "")
    let range = label.range(of: "[0-9]+(\\.[0-9]+)?", options: .regularExpression)
    return range.flatMap { Double(label[$0]) } ?? -1
  }

  private func selectEvidence(_ web: XCUIElement) {
    for label in ["夹具第二情景","只看防守线路","1.5×","按时间"] {
      let option = web.switches[label].firstMatch
      XCTAssertEqual(String(describing: option.value ?? ""), "1", "Still selected \(label)")
    }
    let step = web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "精细步长")).firstMatch
    XCTAssertTrue(String(describing: step.value ?? "").contains("0.1"), "Still 0.1 s steps")
  }

  private func assertTarget(_ element: XCUIElement, inside screen: CGRect) {
    XCTAssertTrue(element.isHittable, "\(element.label) is reachable")
    XCTAssertGreaterThanOrEqual(element.frame.height, 43.8)
    XCTAssertGreaterThanOrEqual(element.frame.width, 43.8)
    XCTAssertTrue(screen.contains(element.frame), "\(element.label) lies inside the visible window")
  }

  private func inLandscape(next: XCUIElement, court: XCUIElement) {
    let deadline = Date().addingTimeInterval(4)
    while next.frame.midX <= court.frame.maxX && Date() < deadline { Thread.sleep(forTimeInterval: 0.12) }
    XCTAssertGreaterThan(next.frame.midX,court.frame.maxX)
  }

  private func inPortrait(next: XCUIElement, court: XCUIElement) {
    let deadline = Date().addingTimeInterval(4)
    while next.frame.minY <= court.frame.maxY && Date() < deadline { Thread.sleep(forTimeInterval: 0.12) }
    XCTAssertGreaterThan(next.frame.minY,court.frame.maxY)
  }

  private func reveal(_ target: XCUIElement, allowLandscapeScroll: Bool = false) {
    let height = safari.frame.height
    let short = allowLandscapeScroll && height < 460
    let upper = short ? 118 : height * 0.1
    let lower = short ? height - 35 : height * 0.82
    let top = short ? 0.37 : 0.29
    let bottom = short ? 0.76 : 0.64
    for _ in 0..<(short ? 12 : 5) {
      let y = target.frame.midY
      if target.isHittable && y > upper && y < lower { return }
      let start = safari.coordinate(withNormalizedOffset: CGVector(dx:0.53,dy:y > lower ? bottom : top))
      let end = safari.coordinate(withNormalizedOffset: CGVector(dx:0.53,dy:y > lower ? top : bottom))
      start.press(forDuration:0.04,thenDragTo:end)
    }
    XCTAssertTrue(target.isHittable,"Find \(target.label) within Safari's actual content")
  }

  private func runScenario(_ id: String) throws {
    continueAfterFailure = false
    defer { XCUIDevice.shared.orientation = .portrait }
    safari.activate()
    XCUIDevice.shared.orientation = .portrait
    let web = safari.webViews.firstMatch
    let enter = web.switches["演示模式"].firstMatch
    let exit = web.switches["退出演示"].firstMatch
    let next = web.buttons["下一步"].firstMatch
    let previous = web.buttons["上一步"].firstMatch
    let play = web.buttons["继续"].firstMatch
    let pause = web.buttons["暂停"].firstMatch
    let slider = web.sliders["演示进度"].firstMatch
    let court = web.images["篮球战术球场，进攻和防守各 1 至 5 号"].firstMatch
    XCTAssertTrue(enter.waitForExistence(timeout: 12))
    waitForTime("2.4",slider:slider)
    selectEvidence(web)
    enter.tap()
    XCTAssertTrue(exit.waitForExistence(timeout:5))
    waitForTime("2.4",slider:slider)
    let portrait = safari.frame
    let landscape = CGRect(x:0,y:0,width:portrait.height,height:portrait.width)
    for target in [exit,next,previous,play,slider] { assertTarget(target,inside:portrait) }
    inPortrait(next:next,court:court)
    shot(id+" paused portrait")
    tree(id+" paused portrait accessibility")

    XCUIDevice.shared.orientation = .landscapeLeft
    inLandscape(next:next,court:court)
    waitForTime("2.4",slider:slider)
    for target in [exit,next,previous,play,slider] { assertTarget(target,inside:landscape) }
    XCTAssertGreaterThan(court.frame.minX,35)
    XCTAssertLessThan(exit.frame.maxX,landscape.maxX-35)
    next.tap()
    waitForTime("2.5",slider:slider)
    shot(id+" paused landscape")
    tree(id+" paused landscape accessibility")

    XCUIDevice.shared.orientation = .portrait
    inPortrait(next:next,court:court)
    waitForTime("2.5",slider:slider)
    selectEvidence(web)
    exit.tap()
    XCTAssertTrue(enter.waitForExistence(timeout:5))
    waitForTime("2.5",slider:slider)
    reveal(next)
    next.tap()
    waitForTime("2.6",slider:slider)
    reveal(enter)
    enter.tap()
    XCTAssertTrue(exit.waitForExistence(timeout:5))

    play.tap()
    let start = timeOf(slider)
    XCTAssertTrue(pause.exists)
    XCUIDevice.shared.orientation = .landscapeRight
    let across = timeOf(slider)
    XCTAssertGreaterThan(across,start)
    XCTAssertLessThan(across,12)
    XCTAssertTrue(pause.exists)
    XCUIDevice.shared.orientation = .portrait
    let returned = timeOf(slider)
    XCTAssertGreaterThan(returned,across)
    XCTAssertLessThan(returned,12)
    // The scratch monitor clicks the real Pause control after the rotation.
    XCTAssertTrue(play.waitForExistence(timeout:8))
    let stopped = timeOf(slider)
    Thread.sleep(forTimeInterval:0.25)
    XCTAssertEqual(timeOf(slider),stopped)
    XCTAssertLessThan(stopped,12)
    selectEvidence(web)
    play.tap()
    Thread.sleep(forTimeInterval:0.25)
    XCTAssertGreaterThan(timeOf(slider),stopped,"Native resume advances the clock")
    XCTAssertTrue(play.waitForExistence(timeout:7))
    print("F1 \(id) paused 2.4/2.5/2.6; active rotation \(start)/\(across)/\(returned) then paused \(stopped)")
  }

  func testTrace() throws {
    continueAfterFailure = false
    defer { XCUIDevice.shared.orientation = .portrait }
    safari.activate()
    let web = safari.webViews.firstMatch
    let enter = web.switches["演示模式"].firstMatch
    let exit = web.switches["退出演示"].firstMatch
    let next = web.buttons["下一步"].firstMatch
    let court = web.images["篮球战术球场，进攻和防守各 1 至 5 号"].firstMatch
    XCTAssertTrue(enter.waitForExistence(timeout:12))
    enter.tap()
    XCTAssertTrue(exit.waitForExistence(timeout:5))
    shot("trace portrait clean")
    XCUIDevice.shared.orientation = .landscapeLeft
    inLandscape(next:next,court:court)
    shot("trace landscape")
    XCUIDevice.shared.orientation = .portrait
    inPortrait(next:next,court:court)
    Thread.sleep(forTimeInterval:4.3)
    shot("trace returned portrait after scratch CSS")
  }

  private func frameLandscapeCourt(_ court: XCUIElement) {
    let height = safari.frame.height
    // Scroll a compact court fully into view before stepping. The baseline's
    // taller-than-visible court is recorded without trying to frame it.
    for _ in 0..<3 {
      let frame = court.frame
      guard frame.height < height - 32, frame.maxY > height - 10, frame.minY > 72 else { return }
      let start=safari.coordinate(withNormalizedOffset:CGVector(dx:0.52,dy:0.77))
      let end=safari.coordinate(withNormalizedOffset:CGVector(dx:0.52,dy:0.54))
      start.press(forDuration:0.05,thenDragTo:end)
    }
  }

  private func runLandscapeEntry(_ testID: String) throws {
    continueAfterFailure=false
    safari.activate()
    XCUIDevice.shared.orientation = .landscapeLeft
    defer { XCUIDevice.shared.orientation = .portrait }
    let web=safari.webViews.firstMatch
    XCTAssertTrue(web.staticTexts["横屏就绪"].firstMatch.waitForExistence(timeout:10))
    let open=web.links["打开验收战术"].firstMatch
    XCTAssertTrue(open.isHittable)
    open.tap()
    let present=web.switches["演示模式"].firstMatch
    let exit=web.switches["退出演示"].firstMatch
    let next=web.buttons["下一步"].firstMatch
    let slider=web.sliders["演示进度"].firstMatch
    let court=web.images["篮球战术球场，进攻和防守各 1 至 5 号"].firstMatch
    XCTAssertTrue(present.waitForExistence(timeout:12))
    XCTAssertTrue(court.exists)
    waitForTime("2.4",slider:slider)
    shot(testID+" native landscape ordinary entry")
    reveal(next, allowLandscapeScroll:true)
    frameLandscapeCourt(court)
    shot(testID+" native landscape ordinary controls")
    next.tap()
    waitForTime("2.5",slider:slider)
    reveal(present, allowLandscapeScroll:true)
    present.tap()
    XCTAssertTrue(exit.waitForExistence(timeout:5))
    waitForTime("2.5",slider:slider)
    XCTAssertTrue(next.isHittable,"Landscape presentation Next reachable")
    XCTAssertTrue(exit.isHittable,"Landscape presentation exit reachable")
    XCTAssertGreaterThanOrEqual(next.frame.height,43.8)
    XCTAssertGreaterThanOrEqual(exit.frame.height,43.8)
    shot(testID+" native landscape presentation")
    next.tap()
    waitForTime("2.6",slider:slider)
    exit.tap()
    XCTAssertTrue(present.waitForExistence(timeout:5))

    XCTAssertTrue(present.isHittable,"The normal landscape button stays reachable after exiting")
    present.tap()
    XCTAssertTrue(exit.waitForExistence(timeout:5))
    XCUIDevice.shared.orientation = .portrait
    waitForTime("2.6",slider:slider)
    XCTAssertTrue(next.isHittable,"Portrait presentation Next reachable after rotation")
    XCTAssertTrue(exit.isHittable,"Portrait presentation exit reachable after rotation")
    shot(testID+" native portrait presentation")
    next.tap()
    waitForTime("2.7",slider:slider)
    exit.tap()
    XCTAssertTrue(present.waitForExistence(timeout:5))
    waitForTime("2.7",slider:slider)
    print("IPHONE \(testID) opened already in landscape; native ordinary/presentation steps 2.4/2.5/2.6, landscape exit and portrait rotation/step/exit at 2.7.")
  }

  func testPortraitOnly() throws {
    continueAfterFailure = false
    safari.activate()
    XCUIDevice.shared.orientation = .portrait
    let web = safari.webViews.firstMatch
    let open = web.links["打开验收战术"].firstMatch
    XCTAssertTrue(open.waitForExistence(timeout:10))
    open.tap()
    let present = web.switches["演示模式"].firstMatch
    let exit = web.switches["退出演示"].firstMatch
    let next = web.buttons["下一步"].firstMatch
    let slider = web.sliders["演示进度"].firstMatch
    XCTAssertTrue(present.waitForExistence(timeout:12))
    waitForTime("2.4",slider:slider)
    reveal(present)
    present.tap()
    XCTAssertTrue(exit.waitForExistence(timeout:5))
    waitForTime("2.4",slider:slider)
    for target in [exit,next,slider] { assertTarget(target,inside:safari.frame) }
    next.tap()
    waitForTime("2.5",slider:slider)
    shot("half-right portrait only presentation")
    exit.tap()
    XCTAssertTrue(present.waitForExistence(timeout:5))
    waitForTime("2.5",slider:slider)
    print("IPHONE half-right opened and completed native step/exit in portrait only.")
  }

  func testLandscapeHalfRight() throws { try runLandscapeEntry("half-right") }
  func testLandscapeFullLeft() throws { try runLandscapeEntry("full-left") }

  func testHalfRight() throws { try runScenario("half-right") }
  func testFullLeft() throws { try runScenario("full-left") }
}
