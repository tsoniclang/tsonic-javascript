# The process belongs to the native state of this command. Its two ends are connected by one Unix socket pair.
from std.ffi import external_call
from .installation import directory, versionof


def program() raises -> String:
    return versionof("tsonic-js")


def runtime() raises -> String:
    return directory("tsonic-js", "runtime")


def interrupted() -> Bool:
    return external_call["__errno_location", Pointer[Int32, MutUntrackedOrigin]]()[] == 4


def launch(descriptor: Int32, file: String) raises -> Int32:
    var node = String("node\0")
    var script = directory("tsonic-js", "command/reader-process.mjs") + "\0"
    var channel = String(descriptor, "\0")
    # Node may be a toolchain launcher. Give it the command's current environment.
    var symbol = external_call["dlsym", Int](Int(0), "environ\0".as_bytes().unsafe_ptr())
    if not symbol:
        raise Error(file, ": cannot read the environment for node")
    var environment = Pointer[Int, ImmUnsafeAnyOrigin](unsafe_from_address=symbol)[]
    var args: Array[Int, 4] = [Int(node.unsafe_ptr()), Int(script.unsafe_ptr()), Int(channel.unsafe_ptr()), 0]
    var pid = Int32(0)
    var status = external_call["posix_spawnp", Int32](
        Pointer(to=pid), node.unsafe_ptr(), Int(0), Int(0), Pointer(to=args), environment
    )
    # The addresses borrow the strings until posix_spawnp returns.
    _ = script.byte_length() + channel.byte_length()
    if status != 0:
        raise Error(file, ": cannot start node to read JavaScript")
    return pid


struct Process(Defaultable, Movable):
    var fd: Int32
    var pid: Int32

    def __init__(out self):
        self.fd = -1
        self.pid = -1

    def start(mut self, file: String) raises:
        if self.pid >= 0:
            return
        var pair = Array[Int32, 2](fill=-1)
        # SOCK_CLOEXEC keeps the command's end out of Node. Pass just the other end to the reader.
        if external_call["socketpair", Int32](Int32(1), Int32(0x80001), Int32(0), Pointer(to=pair)) != 0:
            raise Error(file, ": cannot open the JavaScript reader channel")
        self.fd = pair[0]
        try:
            if external_call["fcntl", Int32, num_fixed_args=2](pair[1], Int32(2), Int32(0)) < 0:
                raise Error(file, ": cannot pass the JavaScript reader channel to node")
            self.pid = launch(pair[1], file)
        finally:
            _ = external_call["close", Int32](pair[1])

    def __deinit__(deinit self):
        if self.fd >= 0:
            _ = external_call["close", Int32](self.fd)
        if self.pid >= 0:
            var status = Int32(0)
            while external_call["waitpid", Int32](self.pid, Pointer(to=status), Int32(0)) < 0:
                if not interrupted():
                    break


def sendline(fd: Int32, text: String, file: String) raises:
    var at = 0
    var bytes = text.as_bytes()
    while at < len(bytes):
        # MSG_NOSIGNAL makes a closed reader an error of this request.
        var sent = external_call["send", Int](fd, bytes.unsafe_ptr().unsafe_offset(at), UInt64(len(bytes) - at), Int32(0x4000))
        if sent < 0 and interrupted():
            continue
        if sent <= 0:
            raise Error(file, ": cannot send the request to the JavaScript reader")
        at += sent


def exchange(mut process: Process, file: String, request: String) raises -> String:
    process.start(file)
    sendline(process.fd, request + "\n", file)
    # The reader writes exactly one line. Another reply cannot arrive before the next request.
    var data = List[UInt8]()
    while True:
        var at = len(data)
        data.resize(at + 16384, UInt8(0))
        var count = external_call["recv", Int](process.fd, data.unsafe_ptr().unsafe_offset(at), UInt64(16384), Int32(0))
        if count < 0 and interrupted():
            data.resize(at, UInt8(0))
            continue
        if count <= 0:
            raise Error(file, ": the JavaScript reader stopped before answering")
        data.resize(at + count, UInt8(0))
        if data[at + count - 1] == 10:
            return String(StringSpan(from_utf8=data))
