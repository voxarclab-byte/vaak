import Capacitor
import UIKit

class VaakBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(VaakIosPlugin())
    }
}
