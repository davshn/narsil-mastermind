// swift-tools-version:5.5
import PackageDescription
let package = Package(
    name: "Demo",
    dependencies: [
        .package(url: "https://github.com/Alamofire/Alamofire.git", from: "5.0.0"),
        .package(url: "https://github.com/vapor/vapor", .upToNextMajor(from: "4.0.0")),
        .package(url: "https://github.com/x/branchy", branch: "main"),
    ]
)
