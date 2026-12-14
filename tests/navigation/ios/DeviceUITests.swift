import XCTest
import ObjectiveC

final class DeviceUITests: XCTestCase {
  private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
  private var web: XCUIElement { safari.webViews.firstMatch }
  private let courtLabel = "篮球战术球场，进攻和防守各 1 至 5 号"

  private func shot(_ label: String) {
    let attachment = XCTAttachment(screenshot:XCUIScreen.main.screenshot())
    attachment.name = label
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  private func tree(_ label: String) {
    let attachment = XCTAttachment(string:safari.debugDescription)
    attachment.name = label
    attachment.lifetime = .keepAlways
    add(attachment)
  }

  private func endpoint(_ mode: String) -> [String:Any] {
    let url = URL(string:"http://127.0.0.1:45629/nav-ios-state?session=" + mode)!
    let request = URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:1)
    let semaphore = DispatchSemaphore(value:0)
    nonisolated(unsafe) var state:[String:Any] = [:]
    URLSession.shared.dataTask(with:request) { data, _, _ in
      if let data, let decoded = try? JSONSerialization.jsonObject(with:data) as? [String:Any] {
        state = decoded
      }
      semaphore.signal()
    }.resume()
    guard semaphore.wait(timeout:.now()+1.25) == .success else { return [:] }
    return state
  }

  @discardableResult
  private func waitState(_ mode: String, _ label: String, timeout: TimeInterval = 7,
                         _ condition: ([String:Any]) -> Bool) -> [String:Any] {
    let deadline = Date().addingTimeInterval(timeout)
    var observed:[String:Any] = [:]
    repeat {
      observed = endpoint(mode)
      if condition(observed) { return observed }
      Thread.sleep(forTimeInterval:0.18)
    } while Date() < deadline
    print("NAV-IOS \(mode) failed observation \(label): \(observed)")
    tree(mode+" "+label+" hierarchy")
    XCTFail("Timed out at \(label) in \(mode)")
    return observed
  }

  private func hash(_ state:[String:Any], _ path:String) -> Bool {
    (state["hash"] as? String ?? "").hasPrefix(path)
  }

  private func title(_ state:[String:Any], _ value:String) -> Bool {
    state["title"] as? String == value
  }

  private func seconds(_ state:[String:Any]) -> Double {
    Double(state["t"] as? String ?? "") ?? -1
  }

  private func name(_ state:[String:Any], _ key:String) -> String? {
    (state[key] as? [String:Any])?["name"] as? String
  }

  private func control(_ label:String) -> XCUIElement {
    let predicate = NSPredicate(format:"label == %@",label)
    return web.descendants(matching:.any).matching(predicate).allElementsBoundByIndex
      .first { $0.isHittable && [.button,.link,.toggle,.switch].contains($0.elementType) }
      ?? web.descendants(matching:.any).matching(predicate).firstMatch
  }

  private func nativeGesture(_ perform: () -> Void) {
    guard let process = NSClassFromString("XCUIApplicationProcess"),
          let pre = class_getInstanceMethod(process,NSSelectorFromString("shouldSkipPreEventQuiescence")),
          let post = class_getInstanceMethod(process,NSSelectorFromString("shouldSkipPostEventQuiescence")) else {
      perform()
      return
    }
    // A Safari window opened or rotated by XCTest can keep reporting animation activity.
    // Send the same native gesture and wait for the corresponding UI or Safari state below.
    let skip: @convention(block) (AnyObject) -> Bool = { _ in true }
    let direct = imp_implementationWithBlock(skip)
    let previousPre = method_setImplementation(pre,direct)
    let previousPost = method_setImplementation(post,direct)
    defer {
      method_setImplementation(pre,previousPre)
      method_setImplementation(post,previousPost)
      imp_removeBlock(direct)
    }
    perform()
    Thread.sleep(forTimeInterval:0.30)
  }

  private func scroll(_ direction:CGFloat = -1, x:CGFloat = 0.76, start:CGFloat = 0.66, distance:CGFloat = 0.30) {
    let from = safari.coordinate(withNormalizedOffset:CGVector(dx:x,dy:start))
    let to = safari.coordinate(withNormalizedOffset:CGVector(dx:x,dy:start+direction*distance))
    nativeGesture { from.press(forDuration:0.05,thenDragTo:to,withVelocity:.default,thenHoldForDuration:0.18) }
    Thread.sleep(forTimeInterval:0.65)
  }

  private func reveal(_ item:XCUIElement) {
    XCTAssertTrue(item.exists || item.waitForExistence(timeout:10),"Find \(item.label) in Safari")
    for _ in 0..<12 {
      let viewport = safari.frame
      let center = item.frame.midY
      if item.isHittable && center > viewport.height*0.16 && center < viewport.height*0.81 { return }
      if center >= viewport.height*0.81 || !item.isHittable && center > viewport.height*0.5 {
        scroll()
      } else {
        if viewport.width > viewport.height {
          scroll(1,x:0.33,start:0.53,distance:0.24)
        } else {
          scroll(1,start:0.32)
        }
      }
    }
    XCTAssertTrue(item.isHittable,"Show \(item.label) in Safari's live viewport")
  }

  private func tap(_ label:String, sticky:Bool = false, mode:String? = nil) {
    let item = control(label)
    XCTAssertTrue(item.exists || item.waitForExistence(timeout:8),"Find \(label)")
    if !sticky { reveal(item) }
    if sticky, !item.isHittable, let mode {
      afterScrolling(mode)
      let state = endpoint(mode)
      let target = state[label=="首页" ? "home" : "back"] as? [String:Any]
      let page = web.otherElements.matching(NSPredicate(format:"label == %@", "Playlines · 篮球战术板")).firstMatch
      if target?["name"] as? String==label, target?["hit"] as? Bool==true,
         let rect = target?["box"] as? [Double], page.exists {
        let frame = page.frame
        let point = relativePoint(frame.minX+rect[0]+rect[2]/2, frame.minY+rect[1]+rect[3]/2)
        nativeGesture { point.tap() }
        return
      }
    }
    XCTAssertTrue(item.isHittable,"Native touch can reach \(label)")
    nativeGesture { item.tap() }
  }

  @discardableResult
  private func takeEffect(_ mode:String, _ description:String, attempts:Int = 3,
                         perform:() -> Void, _ condition:([String:Any])->Bool) -> [String:Any] {
    for attempt in 1...attempts {
      perform()
      let deadline = Date().addingTimeInterval(1.3)
      repeat {
        let observed = endpoint(mode)
        if condition(observed) { return observed }
        Thread.sleep(forTimeInterval:0.18)
      } while Date() < deadline
      print("NAV-IOS \(mode) awaiting \(description), touch attempt \(attempt)")
    }
    return waitState(mode,description,condition)
  }

  private func nextAtLandscapeStage(_ mode:String, _ next:XCUIElement) -> [String:Any] {
    func fits(_ state:[String:Any]) -> Bool {
      guard let field = state["field"] as? [Double], let viewport = state["viewport"] as? [Double],
            let court = state["court"] as? [Double], let controls = state["controls"] as? [Double],
            let button = state["next"] as? [String:Any], let box = button["box"] as? [Double] else { return false }
      let top = viewport[1]+52
      let bottom = viewport[1]+viewport[3]
      return field[1] >= top-1 && field[1]+field[3] <= bottom+1 && button["hit"] as? Bool == true
        && box[1] >= top-1 && box[1]+box[3] <= bottom+1 && controls[0] >= court[0]+court[2]-1
    }
    for _ in 0..<8 {
      afterScrolling(mode)
      let state = endpoint(mode)
      if fits(state) { break }
      guard let field = state["field"] as? [Double], let view = state["viewport"] as? [Double] else { continue }
      let target = view[1]+52+max(15,(view[3]-52-field[3])/2)
      scrollDetail(state,delta:field[1]-target)
    }
    let aligned = waitState(mode,"native landscape court and controls in the same visible area",fits)
    shot(mode+" landscape court and controls side by side")
    return takeEffect(mode,"actual next step in landscape",perform: { self.nativeGesture { next.tap() } }) {
      self.seconds($0)>self.seconds(aligned)
    }
  }

  private func relativePoint(_ x:CGFloat,_ y:CGFloat) -> XCUICoordinate {
    safari.coordinate(withNormalizedOffset:CGVector(dx:0,dy:0))
      .withOffset(CGVector(dx:x,dy:y))
  }

  private func visibleCard(_ state:[String:Any], _ route:String) -> [String:Any]? {
    (state["list"] as? [[String:Any]])?.first {
      $0["route"] as? String == route && $0["tap"] is [Double]
    }
  }

  private func browserBack(_ mode:String) {
    tree(mode+" before system Safari Back")
    let before = endpoint(mode)["at"] as? Double ?? 0
    let toolbarBack = safari.buttons.matching(NSPredicate(format:"identifier IN %@",["BackButton","NavigationBarBackButton"]))
      .allElementsBoundByIndex.first { $0.isHittable && $0.isEnabled }
    if let toolbarBack {
      print("NAV-IOS \(mode) Safari chrome Back toolbar at \(before)")
      nativeGesture { toolbarBack.tap() }
    } else {
      let screen = safari.frame
      let edge = relativePoint(2,screen.height*0.48)
      let middle = relativePoint(screen.width*0.55,screen.height*0.48)
      print("NAV-IOS \(mode) Safari chrome Back edge swipe at \(before)")
      nativeGesture { edge.press(forDuration:0.04,thenDragTo:middle,withVelocity:.fast,thenHoldForDuration:0.07) }
    }
  }

  private func afterScrolling(_ mode:String) {
    var previous = Double.nan
    var stable = 0
    let deadline = Date().addingTimeInterval(4)
    repeat {
      let current = endpoint(mode)["scroll"] as? Double ?? Double.nan
      stable = abs(previous-current)<0.5 ? stable+1 : 0
      if stable>=2 { return }
      previous = current
      Thread.sleep(forTimeInterval:0.25)
    } while Date() < deadline
  }

  private func scrollDetail(_ state:[String:Any], delta:Double) {
    guard let view = state["viewport"] as? [Double], let back = state["back"] as? [String:Any],
          let label = back["name"] as? String, let rect = back["box"] as? [Double],
          let nav = state["nav"] as? [Double] else { return }
    let anchor = control(label)
    guard anchor.exists else { return }
    let frame = anchor.frame
    let ox = frame.minX-CGFloat(rect[0])
    let oy = frame.minY-CGFloat(rect[1])
    let upper = nav[1]+nav[3]+28
    let lower = view[1]+view[3]-55
    let distance = min(90,max(32,abs(delta)))
    let start = delta>0 ? lower : upper
    let end = delta>0 ? max(upper,start-distance) : min(lower,start+distance)
    let x = ox+CGFloat(view[0]+view[2]*0.23)
    nativeGesture {
      relativePoint(x,oy+CGFloat(start)).press(forDuration:0.07,thenDragTo:relativePoint(x,oy+CGFloat(end)),
                                               withVelocity:.slow,thenHoldForDuration:0.20)
    }
  }

  private func nav(_ state:[String:Any], label:String? = nil) -> Bool {
    if let label, name(state,"back") != label { return false }
    guard name(state,"home")=="首页", let viewport = state["viewport"] as? [Double],
          viewport.count == 4, (state["overflow"] as? Double ?? 999) <= 1 else { return false }
    let keys = label == nil ? ["home"] : ["back","home"]
    for key in keys {
      guard let target = state[key] as? [String:Any], let rect = target["box"] as? [Double],
            target["hit"] as? Bool == true, rect.count == 4, min(rect[2],rect[3]) >= 43.99,
            rect[0] >= viewport[0]-1, rect[1] >= viewport[1]-1,
            rect[0]+rect[2]<=viewport[0]+viewport[2]+1, rect[1]+rect[3]<=viewport[1]+viewport[3]+1,
            (target["textWidth"] as? Double ?? 999) <= (target["width"] as? Double ?? 0)+1 else { return false }
    }
    return true
  }

  private func positionEditorCourt(_ mode:String, _ court:XCUIElement, needsBlank:Bool) -> [String:Any] {
    XCTAssertTrue(court.exists || court.waitForExistence(timeout:10))
    for _ in 0..<7 {
      afterScrolling(mode)
      let state = endpoint(mode)
      guard let bounds = state["court"] as? [Double], let view = state["viewport"] as? [Double],
            let token = (state["actor"] as? [String:Any])?["box"] as? [Double] else { continue }
      let navigationBottom = (state["nav"] as? [Double]).map { $0[1]+$0[3] } ?? 52
      let top = max(view[1]+73,navigationBottom+15)
      let bottom = view[1]+view[3]-50
      let marker = token[1]+token[3]/2
      if marker>=top && marker<=bottom && (!needsBlank || state["blank"] is [Double]) { return state }
      let towardsBottom = marker>view[1]+view[3]*0.57
      let start = towardsBottom ? bottom : top
      let end = towardsBottom ? max(top,start-65) : min(bottom,start+65)
      let screen = court.frame
      let ox = screen.minX-CGFloat(bounds[0])
      let oy = screen.minY-CGFloat(bounds[1])
      let x = ox+CGFloat(view[0]+view[2]*0.23)
      nativeGesture {
        relativePoint(x,oy+CGFloat(start)).press(forDuration:0.08,thenDragTo:relativePoint(x,oy+CGFloat(end)),
                                                withVelocity:.slow,thenHoldForDuration:0.20)
      }
    }
    shot(mode+" editor court position failure")
    let final = endpoint(mode)
    print("NAV-IOS \(mode) editor position: \(final)")
    XCTFail("Could not align the editor court inside Safari's visible area")
    return final
  }

  private func editorGestures(_ mode:String) -> String {
    let court = web.images[courtLabel].firstMatch
    let initial = positionEditorCourt(mode,court,needsBlank:true)
    let blank = initial["blank"] as! [Double]
    let initialCourt = initial["court"] as! [Double]
    let initialY = initial["scroll"] as! Double
    let screenCourt = court.frame
    let x = screenCourt.minX + CGFloat((blank[0]-initialCourt[0])/initialCourt[2])*screenCourt.width
    let y = screenCourt.minY + CGFloat((blank[1]-initialCourt[1])/initialCourt[3])*screenCourt.height
    nativeGesture {
      relativePoint(x,y).press(forDuration:0.08,thenDragTo:relativePoint(x,max(y-64,98)),
                              withVelocity:.slow,thenHoldForDuration:0.18)
    }
    let scrolled = waitState(mode,"blank court scrolls and leaves players in place") {
      ($0["scroll"] as? Double ?? initialY) > initialY+8
        && ($0["actor"] as? [String:Any])?["anchor"] as? String == (initial["actor"] as? [String:Any])?["anchor"] as? String
    }
    print("NAV-IOS \(mode) blank scroll \(initialY)→\(scrolled["scroll"] ?? "?")")
    shot(mode+" blank court scroll")
    let before = positionEditorCourt(mode,court,needsBlank:false)
    let actor = before["actor"] as! [String:Any]
    let old = actor["anchor"] as! String
    let moved = takeEffect(mode,"player drag changes and saves the actor anchor",perform: {
      self.afterScrolling(mode)
      let measured = self.endpoint(mode)
      guard let box = measured["court"] as? [Double],
            let token = (measured["actor"] as? [String:Any])?["box"] as? [Double] else { return }
      let screen = court.frame
      let x = screen.minX + CGFloat((token[0]+token[2]/2-box[0])/box[2])*screen.width
      let y = screen.minY + CGFloat((token[1]+token[3]/2-box[1])/box[3])*screen.height
      self.nativeGesture {
        self.relativePoint(x,y).press(forDuration:0.09,thenDragTo:self.relativePoint(x+30,y+14),withVelocity:.slow,thenHoldForDuration:0.15)
      }
    }) {
      let anchor = ($0["actor"] as? [String:Any])?["anchor"] as? String
      return anchor != nil && anchor != old && ($0["draft"] as? [String:Any])?["title"] as? String == "验收挡拆"
    }
    let new = (moved["actor"] as! [String:Any])["anchor"] as! String
    print("NAV-IOS \(mode) actor drag \(old)→\(new)")
    shot(mode+" moved player")
    return new
  }

  private func execute(_ mode:String) {
    continueAfterFailure = false
    defer { nativeGesture { XCUIDevice.shared.orientation = .portrait } }
    safari.activate()
    nativeGesture { XCUIDevice.shared.orientation = mode=="portrait" ? .portrait : .landscapeLeft }
    let cold = web.staticTexts[mode=="portrait" ? "竖屏启动准备" : "横屏启动准备"].firstMatch
    XCTAssertTrue(cold.waitForExistence(timeout:12))
    XCTAssertTrue(cold.isHittable)
    shot(mode+" system orientation before opening")
    tap("打开导航验收")
    let home = waitState(mode,"opens directly at home in the chosen orientation") {
      self.title($0,"我的战术") && $0["orientation"] as? String==mode
    }
    XCTAssertEqual(home["scroll"] as? Double,0)
    shot(mode+" cold home")
    takeEffect(mode,"opened teaching",perform: { self.tap("教学库",sticky:true) }) { self.hash($0,"#teaching") }
    takeEffect(mode,"native Safari Back returns to the opening home",perform: { self.browserBack(mode) }) {
      self.title($0,"我的战术") && ($0["scroll"] as? Double ?? 99)<=2
    }
    shot(mode+" system history returned to home")
    takeEffect(mode,"teaching opened after system Safari Back",perform: { self.tap("教学库",sticky:true) }) {
      self.hash($0,"#teaching")
    }
    takeEffect(mode,"defense teaching filter",perform: { self.tap("防守教学") }) {
      $0["teachingFilter"] as? String == "defense"
    }
    // D-03 is the active defensive pick-and-roll lesson in the half-court catalog.
    let teachingLink = "山猫 · 上提延误与弱侧协防顺下，查看演示"
    let teachingRoute = "#player?id=hc-v1-wnba-hedge-low-help"
    reveal(control(teachingLink))
    let source = waitState(mode,"teaching filter and card") {
      self.hash($0,"#teaching") && $0["teachingFilter"] as? String == "defense"
    }
    let opening = takeEffect(mode,"teaching player and visible destination labels",perform: { self.tap(teachingLink) }) {
      self.hash($0,teachingRoute) && self.nav($0,label:"返回教学库") && self.seconds($0)>=0
    }
    shot(mode+" teaching player controls")
    let next = web.buttons.matching(NSPredicate(format:"label BEGINSWITH %@", "下一")).firstMatch
    let stepped: [String:Any]
    if mode=="landscape" {
      stepped = nextAtLandscapeStage(mode,next)
    } else {
      reveal(next)
      stepped = takeEffect(mode,"native replay step",perform: { self.nativeGesture { next.tap() } }) {
        self.seconds($0)>self.seconds(opening)
      }
    }
    let time = seconds(stepped)
    takeEffect(mode,"enters presentation by native touch",perform: { self.tap("演示模式") }) {
      $0["animated"] as? Bool == true
    }
    takeEffect(mode,"native exit keeps replay time",perform: { self.tap("退出演示",sticky:true) }) {
      $0["animated"] as? Bool == false && abs(self.seconds($0)-time)<=0.002
    }
    nativeGesture { XCUIDevice.shared.orientation = mode=="portrait" ? .landscapeLeft : .portrait }
    let direction = mode=="portrait" ? "landscape" : "portrait"
    waitState(mode,"opposite orientation and valid navigation at same time") {
      $0["orientation"] as? String==direction && self.nav($0,label:"返回教学库") && abs(self.seconds($0)-time)<=0.002
    }
    if direction=="landscape" {
      _ = nextAtLandscapeStage(mode,next)
    } else {
      takeEffect(mode,"scrolled portrait player navigation remains tappable",perform: { self.scroll() }) {
        self.nav($0,label:"返回教学库") && ($0["scroll"] as? Double ?? 0)>2
      }
    }
    shot(mode+" rotated and scrolled player")
    let recovered = takeEffect(mode,"returned teaching filter",perform: {
      if self.hash(self.endpoint(mode),teachingRoute) { self.tap("返回教学库",sticky:true,mode:mode) }
    }) {
      self.hash($0,"#teaching") && $0["teachingFilter"] as? String == "defense" && self.visibleCard($0,teachingRoute) != nil
    }
    print("NAV-IOS \(mode) teaching scroll source \(source["scroll"] ?? "?") restored \(recovered["scroll"] ?? "?")")
    shot(mode+" recovered teaching")
    // Tap the visible part of the same link without first revealing it. XCTest's
    // default tap point can lie offscreen after rotation on a 447 px tall card.
    takeEffect(mode,"teaching player reopened before using home",perform: {
      guard let card = self.visibleCard(self.endpoint(mode),teachingRoute),
            let box = card["box"] as? [Double], let point = card["tap"] as? [Double] else { return }
      let item = self.control(teachingLink)
      XCTAssertTrue(item.exists)
      let rect = item.frame
      let native = self.relativePoint(rect.minX+point[0]-box[0],rect.minY+point[1]-box[1])
      self.nativeGesture { native.tap() }
    }) { self.hash($0,teachingRoute) }
    takeEffect(mode,"scrolled replay before home",perform: { self.scroll(x:0.32) }) {
      ($0["scroll"] as? Double ?? 0)>2 && self.nav($0,label:"返回教学库")
    }
    shot(mode+" home in scrolled teaching replay")
    takeEffect(mode,"home returned from the scrolled detail",perform: { self.tap("首页",sticky:true,mode:mode) }) {
      self.title($0,"我的战术") && ($0["scroll"] as? Double ?? 99)<=2
    }
    takeEffect(mode,"personal saved filter selected",perform: { self.tap("已保存") }) {
      $0["personalFilter"] as? String=="saved"
    }
    takeEffect(mode,"personal replay provided edit entry",perform: { self.tap("验收挡拆，打开回放") }) {
      self.hash($0,"#player") && self.nav($0,label:"返回我的战术")
    }
    takeEffect(mode,"personal editor and its destination",perform: { self.tap("继续编辑") }) {
      self.hash($0,"#editor") && self.nav($0,label:"返回战术回放")
    }
    let anchor = editorGestures(mode)
    takeEffect(mode,"preview from real editor",perform: { self.tap("预览") }) {
      self.hash($0,"#player") && ($0["params"] as? [String:String])?["preview"]=="1" && self.nav($0,label:"返回画板")
    }
    takeEffect(mode,"scrolled preview still has reachable nav",perform: { self.scroll(x:0.32) }) {
      self.nav($0,label:"返回画板") && ($0["scroll"] as? Double ?? 0)>2
    }
    shot(mode+" scrolled preview")
    takeEffect(mode,"restored direct actor drag inside editor",perform: { self.tap("返回画板",sticky:true,mode:mode) }) {
      self.hash($0,"#editor") && ($0["actor"] as? [String:Any])?["anchor"] as? String==anchor
    }
    shot(mode+" restored editor draft")
    takeEffect(mode,"home preserves personal filter and saved draft",perform: { self.tap("首页",sticky:true,mode:mode) }) {
      self.title($0,"我的战术") && $0["personalFilter"] as? String=="saved" && ($0["draft"] as? [String:Any])?["title"] as? String=="验收挡拆"
    }
    shot(mode+" recovered personal filter")
    print("NAV-IOS \(mode) PASS")
  }

  func testColdPortrait() { execute("portrait") }
  func testColdLandscape() { execute("landscape") }
}
