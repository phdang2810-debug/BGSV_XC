# Kế hoạch chuyển tool từ bản cá nhân sang công ty

File này nói **làm gì, theo thứ tự nào, khi nào được đi tiếp**. Chi tiết từng dòng config nằm trong [ADAPTING.md](ADAPTING.md).

Repo này công khai: **mọi tên thật, ID nhân viên, link và token chỉ nằm trong repo và server của công ty.** ID trong file này (`E12345`) là giả.

## 1. Tóm tắt

**Mỗi giai đoạn chỉ cấp thêm đúng một quyền.** Quyền chưa cấp thì tool không thể làm hỏng gì ở đó.

| Giai đoạn | Widget được bật | Quyền mới | Có thể thay đổi gì ở hệ thống thật |
|---|---|---|---|
| 0. Xin phép, thu thập thông tin | | | Không |
| 1. Đưa tool vào công ty, chạy giả lập | Tất cả, dữ liệu giả | | Không |
| 2. Nối Jira | TnR Tickets, Machines, INT Team | Jira: đọc | Không |
| 3. Nối repo code thật, chỉ chạy **Check** | + Trigger Integration | GitHub: đọc | Không |
| 4. Push thật | như trên | GitHub: ghi code | Branch và tag mới |
| 5. Build thật | + GitHub Actions | GitHub: chạy Actions | Tạo lần build |
| 6. Copy thật | + Jenkins Copy | Jenkins: chạy một job | File ở thư mục đích |
| 7. Đăng nhập bằng ID nhân viên | như trên | Đăng nhập công ty | |
| 8. Cho vài người dùng thử, rồi cả team | + chuỗi 3 bước tự động | Mở cho nhiều người | |

Giai đoạn 2 đến 6 chỉ **một người** dùng, mở tool qua SSH tunnel. **Không mở cho người thứ hai trước khi xong giai đoạn 7**, vì bản hiện tại chưa có đăng nhập.

## 2. ID nhân viên dùng như thế nào

### Hai loại danh tính

| | Tài khoản dùng chung của tool (service account) | ID của nhân viên |
|---|---|---|
| Để làm gì | Tool gọi GitHub, Jira, Jenkins | Biết **ai** bấm nút, và người đó được làm gì |
| Nằm ở đâu | `.env` và SSH key trên server | Phiên đăng nhập công ty (SSO) |
| Nhân viên nghỉ việc | Không ảnh hưởng | Mất quyền vào tool ngay khi IT khóa ID |

Tool **không bao giờ hỏi mật khẩu** của ID. Việc đăng nhập do hệ thống của công ty làm.

### Hai cách ghi nhận người thực hiện

| | Cách A: tài khoản dùng chung + ghi ID | Cách B: mỗi người một token |
|---|---|---|
| GitHub, Jenkins hiện người chạy | Tài khoản dùng chung, ID nằm trong commit, tag và tham số | Đúng nhân viên đó |
| Nhân viên phải làm | Chỉ đăng nhập | Tự tạo và gia hạn token GitHub, Jenkins |
| Rủi ro | Tool phải tự kiểm tra quyền từng người | Server giữ token của cả team, phải mã hóa |
| Chuỗi tự động khi đã đóng trang | Chạy bình thường | Chỉ chạy khi server lưu sẵn token |
| Sửa code | Ít | Nhiều |

**Đề xuất: cách A.** Chỉ làm cách B nếu bộ phận bảo mật bắt buộc GitHub và Jenkins phải hiện đúng tên từng người. Hỏi việc này ngay ở giai đoạn 0.

### Bảng ID và hồ sơ

ID có thể không giống tên tài khoản ở mọi hệ thống, nên cần bảng nối. File `data/people.json` trên server (sẽ làm ở giai đoạn 7):

```json
{
  "E12345": { "name": "Nguyễn Văn A", "email": "", "github": "e12345_abc", "jira": "E12345", "jenkins": "E12345", "role": "integrator", "active": true }
}
```

| Hệ thống | ID thường xuất hiện thế nào | Cách kiểm tra |
|---|---|---|
| GitHub Enterprise Cloud, tài khoản do công ty quản lý | `<ID>_<mã công ty>`, tức là **có thêm phần đuôi** | Xem tên trên trang cá nhân GitHub |
| GitHub Enterprise Server | Thường trùng ID, một số ký tự có thể bị đổi | Như trên |
| Jira Server/Data Center | Thường trùng ID | Trang hồ sơ, mục Username |
| Jira Cloud | Nhận diện bằng email và `accountId`, **không có username** | Hỏi người quản trị Jira |
| Jenkins | Thường trùng ID khi nối LDAP hoặc SSO | Bấm vào tên mình, xem Jenkins User ID |

- Lấy danh sách từ IT (file CSV hoặc nhóm trong hệ thống tài khoản). Chỉ lấy các cột ở trên, không lấy ngày sinh, số điện thoại...
- Dùng **ID làm khóa**, không dùng tên: tên có thể trùng hoặc đổi.
- INT Team và Machines cũng nối theo ID, để không phải gõ tên và không giữ máy bằng tên người khác.

### Quyền trong tool

| Vai trò | Xem ticket, trạng thái, log | Giữ máy, đặt lịch | Check | Chạy bước 1, 2, 3 | Sửa danh sách người, máy |
|---|---|---|---|---|---|
| `viewer` | Có | Của mình | Không | Không | Không |
| `integrator` | Có | Của mình | Có | Có | Không |
| `admin` | Có | Tất cả | Có | Có | Có |

Chỉ cấp `integrator` cho người **vốn đã có quyền ghi** vào repo BSW và quyền chạy job Jenkins đó. Nếu không, tool trở thành đường vòng qua phân quyền của công ty.

## 3. Các giai đoạn

### Giai đoạn 0. Xin phép và thu thập thông tin

- [ ] Quản lý và bảo mật đồng ý: tool được chạy, server giữ một bản clone của source code, dùng tài khoản dùng chung.
- [ ] Bảo mật trả lời: cách A có đủ để truy vết không?
- [ ] Có server nội bộ, có người chịu trách nhiệm vận hành.
- [ ] Có câu trả lời cho các câu hỏi ở mục 6.

**Đi tiếp khi:** có đồng ý bằng văn bản.

### Giai đoạn 1. Đưa tool vào công ty, chạy giả lập

1. Tải ZIP của repo này, tạo repo **private** mới tên `Tool` ở công ty. Không fork, không mirror, để không kéo theo lịch sử.
2. Trước lần push đầu tiên, xóa các phần chỉ dành cho bản mẫu: `.github/workflows/pages.yaml`, `real-jenkins.yaml`, `record-clip.yaml`, và `.devcontainer/`, `tools/clip/`.
3. Bật branch protection cho `main`: phải qua PR và có người duyệt. Ai sửa được code của tool là dùng được mọi token của nó.
4. Chuẩn bị server: Node.js 20.12 trở lên, git, thêm `git-lfs` nếu repo BSW dùng LFS. Ổ đĩa đủ cho một bản clone đầy đủ của repo BSW. Tạo user hệ thống riêng, ví dụ `swint`, không có quyền admin.
5. Chạy `npm test` rồi `npm run dev`, và mở từ máy bạn:

   ```
   ssh -L 3000:127.0.0.1:3000 <user>@<server>
   ```

   Sau đó vào `http://127.0.0.1:3000`.

**Đi tiếp khi:** test đạt, chạy hết 3 bước giả lập trên server công ty.

### Giai đoạn 2. Nối Jira (chỉ đọc)

Làm theo mục 4 bên dưới, rồi tạo `config/config.local.json` với `"widgets": ["tnr-tickets", "machines", "team"]`. Phần chưa bật sẽ không hiện trên trang.

- [ ] TnR Tickets hiện đúng ticket của dự án.
- [ ] Mở ít nhất 10 ticket thật, viết theo nhiều kiểu khác nhau.

**Đi tiếp khi:** danh sách ticket đúng. Chỉ dùng `npm start` từ đây trở đi, vì `npm run dev` luôn là dữ liệu giả.

### Giai đoạn 3. Nối repo có source code thật, chỉ chạy Check

Đây là giai đoạn quan trọng nhất: tool đọc code thật nhưng **chưa có quyền ghi**.

1. Tạo SSH deploy key **chỉ đọc** cho repo BSW. Đặt trên server, dưới user `swint`.
2. `GITHUB_TOKEN` chỉ có Contents: đọc, Pull requests: đọc, Actions: đọc.
3. Điền `repo`, `github`, `integration` theo ADAPTING.md mục 3. Tên file, tên trường và tên script thật chỉ ghi ở đây.
4. Thêm `"integration"` vào `widgets`, khởi động lại.
5. Lấy **5 đến 10 ticket đã làm tay xong**, bấm **Use this ticket** rồi **Check**. So phần diff trong console với commit làm tay ngày trước.

| Cần so | Đúng khi |
|---|---|
| Tag trong JSON | Mọi file của dòng xe đều đổi, giá trị đủ 18 ký tự **tính cả hai dấu ngoặc kép** |
| F195 | Chỉ file của đúng model đổi, là số thập phân |
| Đường dẫn BSW | Đúng dòng `export ...=""` |
| Cherry-pick, revert | Đúng PR; conflict xảy ra ở đúng file như khi làm tay |
| File khác | Không bị đổi, kể cả ký tự xuống dòng |

Với ticket cũ, Check sẽ báo thêm branch hoặc tag đã tồn tại. Đó là bình thường.

Repo dùng submodule hoặc LFS thì chưa được thử với tool này, nên kiểm tra kỹ ở đây. Tool không tải nội dung submodule.

**Đi tiếp khi:** diff của tất cả ticket khớp bản làm tay, hoặc giải thích được chỗ khác.

### Giai đoạn 4. Push thật (bước 1)

1. **Hỏi trước:** push branch `int/...` hoặc tag mới có tự kích hoạt workflow, thông báo hay release nào không?
2. Nếu được, thử trước trên một repo private khác của công ty, là bản sao của repo BSW. Chỉ cần đổi `repo` trong config.
3. Đổi deploy key sang có quyền ghi. Không cho tài khoản này quyền bỏ qua branch protection.
4. Nhờ quản trị repo đặt ruleset: tài khoản của tool chỉ được **tạo mới** branch theo mẫu của team và tag, không được sửa, xóa hay force push.
5. Dùng một ticket thử, với tên branch và tag dễ nhận ra. Chạy bước 1.

Kiểm tra sau khi chạy:

- [ ] GitHub có branch đúng tên, tag nằm **đúng commit mới nhất**.
- [ ] Lịch sử có đủ commit cherry-pick và revert.
- [ ] Jira hiện branch và commit trong mục Development của ticket.

Tool không ghi đè: branch hoặc tag đã có thì nó dừng. Branch và tag được push cùng lúc, thiếu quyền một trong hai thì không cái nào lên.

**Đi tiếp khi:** 3 ticket thật chạy đúng, có người thứ hai xem lại trên GitHub.

### Giai đoạn 5. Build thật (bước 2)

1. Cho `GITHUB_TOKEN` thêm quyền Actions: ghi.
2. Kiểm tra hai file trong `targets`: có `workflow_dispatch`, có trên default branch **và** trên branch được build, không có input bắt buộc. Có input thì phải sửa `dispatch` trong `src/server/github.js`.
3. Thêm `"github-actions"` vào `widgets`, khởi động lại, chạy KmsOn rồi KmsOff.
4. Mở log build, tìm link output. Sửa `outputLinkPattern` cho khớp. Link bị che thành `***` thì tool không đọc được, phải sửa workflow.

Commit mới nhất chưa có tag thì tool không cho chạy.

**Đi tiếp khi:** cả hai target đạt, và kết quả giống khi bấm tay trên GitHub.

### Giai đoạn 6. Copy thật (bước 3)

Làm theo mục 5 bên dưới. Lần đầu dùng **một thư mục đích để thử**, so file với bản copy tay.

**Đi tiếp khi:** file giống hệt, và đường dẫn sai thì job báo lỗi chứ không ghi nhầm chỗ.

### Giai đoạn 7. Đăng nhập bằng ID nhân viên

**Phần này chưa có trong code.** Cách đề xuất: đặt một reverse proxy của công ty phía trước, proxy cho đăng nhập SSO rồi chuyển ID cho tool.

```
Trình duyệt --HTTPS--> Proxy (đăng nhập bằng ID) --X-Employee-Id--> Tool (127.0.0.1:3000) --> GitHub, Jira, Jenkins
```

Yêu cầu bắt buộc với proxy:

- **Xóa** `X-Employee-Id` do trình duyệt gửi lên, rồi mới ghi giá trị thật. Thiếu bước này thì ai cũng giả được ID người khác.
- Tool vẫn chỉ nghe ở `127.0.0.1`, để không ai đi vòng qua proxy.
- Tên miền nằm trong `allowedHosts`.

Việc cần sửa trong code:

| # | Việc | Ở đâu |
|---|---|---|
| 1 | Đọc ID từ header, tra `data/people.json`. Không có ID, không có trong bảng, hoặc `active: false` thì từ chối | `src/server/app.js`, file mới `src/server/people.js` |
| 2 | Khai báo vai trò tối thiểu cho mọi route, thiếu khai báo thì từ chối | `src/server/app.js`, các `src/widgets/*/server.js` |
| 3 | Hiện tên và ID ở góc trên, bỏ ô "Your name" phải tự gõ | `src/web/`, `src/widgets/integration/client-panels.js`, `src/widgets/machines/client.js` |
| 4 | Ghi `Triggered-by: E12345` vào cuối commit và vào tag. **Giữ nguyên dòng đầu** `<ticket> SW INT trigger auto for <tag>` để Jira nối được | `src/widgets/integration/flow.js` |
| 5 | Ghi ID vào log mỗi lần chạy, và một file nhật ký chung: thời gian, ID, hành động, ticket, branch, kết quả | `src/widgets/integration/run-log.js`, file mới `src/server/audit.js` |
| 6 | Gửi ID sang Jenkins | `startCopy` trong `src/widgets/jenkins/server.js` |
| 7 | Chỉ người bắt đầu, hoặc `admin`, được dừng, giải quyết conflict hay xác nhận push | `src/widgets/integration/server.js`, `src/server/chain.js` |
| 8 | Máy và lịch nghỉ gắn với ID; chỉ người giữ máy hoặc `admin` được trả máy | `src/widgets/machines/server.js`, `src/widgets/team/server.js` |
| 9 | Test: thiếu header, ID bị khóa, sai vai trò, tự gửi header giả qua proxy | `tests/` |

**Đi tiếp khi:** ID bị khóa không vào được, `viewer` không chạy được bước nào, và từ một commit tra ra được đúng người.

### Giai đoạn 8. Dùng thử, rồi cả team

1. Hai người dùng thử cho ticket thật. Người còn lại vẫn làm tay như cũ.
2. Lúc này mới dùng **Run all 3 steps**.
3. Ổn thì thêm dần từng người vào `people.json`, có hướng dẫn ngắn và người liên hệ (`contact` trong config).
4. Chạy như một service, chỉ **một bản**. Tắt tool giữa chừng sẽ dừng chuỗi tự động, nên cập nhật ngoài giờ.
5. Sao lưu `data/*.json`. Đặt lịch xóa log cũ trong `data/logs/`, vì log có diff của source code.
6. Ghi ngày hết hạn của mọi token vào lịch, đặt nhắc trước hai tuần.

Mỗi lần chỉ một ticket chạy được bước 1, người khác phải chờ. Nếu cả team thấy chậm thì mới cần sửa phần này.

## 4. Cấu hình Jira

Tool **chỉ đọc** Jira, không tạo hay sửa ticket.

### Bước 1. Xác định loại Jira

Địa chỉ `*.atlassian.net` là Cloud. Địa chỉ riêng của công ty thường là Server/Data Center.

| | Jira Server/Data Center | Jira Cloud |
|---|---|---|
| `searchPath` | `/rest/api/2/search` | `/rest/api/2/search/jql` |
| `JIRA_USER` trong `.env` | **Để trống** | Email của tài khoản |
| `JIRA_TOKEN` | Personal Access Token | API token |
| Nơi tạo token | Hồ sơ, mục Personal Access Tokens | Trang bảo mật của tài khoản Atlassian |

### Bước 2. Tài khoản và quyền

Tài khoản dùng chung cần trong đúng dự án đó: **Browse Projects** và **View Development Tools**. Không cấp quyền sửa.

Thử token trên server. Data Center:

```
curl -H "Authorization: Bearer $JIRA_TOKEN" https://<jira>/rest/api/2/myself
```

Phải trả về đúng tên tài khoản dùng chung.

### Bước 3. Config

```json
"jira": {
  "baseUrl": "https://<jira>",
  "searchPath": "/rest/api/2/search",
  "jql": "project = <KEY> AND statusCategory != Done ORDER BY updated DESC"
}
```

- Tool lấy **50 ticket đầu tiên** của câu JQL. Thử câu JQL trong ô tìm kiếm của Jira trước, rồi thu hẹp cho đủ dùng.
- Jira có đường dẫn phụ, ví dụ `https://<host>/jira`, thì giữ phần đó trong `baseUrl`.

### Bước 4. Kiểm tra Jira đã nối GitHub

Bạn nói ở công ty commit có mã ticket là tự nối được, nên chỉ cần xác nhận:

1. Mở một ticket đã có commit, xem mục **Development**. Bấm vào commit.
2. So địa chỉ GitHub của commit đó với `repo.webUrl`. **Phải cùng phần đầu**, nếu không tool sẽ bỏ qua commit.
3. Chạy `npm run check`. Dòng `Jira linked commits` phải hiện một ticket và branch của nó.

Tool đọc mục này qua một API nội bộ của Jira (`dev-status`). Nó chạy được trên Jira Cloud nhưng **chưa thử trên Data Center**. Nếu công ty chặn, đổi `src/server/ticket-branches.js` sang lấy branch từ dòng Release branch trong ticket.

Jira cập nhật commit có thể chậm vài phút. Lúc đó bước 2 chưa thấy branch, bấm **Search again**.

## 5. Cấu hình Jenkins

### Bước 1. Pipeline

Công ty đã có pipeline copy thì **dùng lại**, chỉ khai báo đường dẫn và tên tham số. Chưa có thì đưa `tools/jenkins/copy-output.Jenkinsfile` cho người giữ Jenkins xem và sửa.

Nhờ người giữ Jenkins thêm hai thứ:

- **Danh sách thư mục đích được phép**, kiểm tra ngay đầu pipeline. Hiện ô đích nhập được đường dẫn bất kỳ.

  ```groovy
  if (!params.DEST_PATH.startsWith('/mnt/share/ota/') || params.DEST_PATH.contains('..')) error 'DEST_PATH is not allowed'
  ```

- **Tham số `TRIGGERED_BY`** để nhận ID nhân viên. Đặt giá trị mặc định rỗng để người chạy tay không bị ảnh hưởng. Tool sẽ gửi giá trị này sau giai đoạn 7.

### Bước 2. Tài khoản và quyền

| Quyền | Phạm vi | Dùng để |
|---|---|---|
| Overall/Read | Toàn hệ thống | Đăng nhập API |
| Job/Read | Chỉ folder chứa pipeline | Đọc trạng thái |
| Job/Build | Chỉ pipeline này | Chạy copy |

Không cấp Configure, Delete hay Administer. Đăng nhập bằng tài khoản dùng chung, mở mục Security của tài khoản, tạo **API Token**. Không dùng mật khẩu.

Nếu Jenkins dùng SSO, hỏi trước cách đăng nhập bằng tài khoản dùng chung để tạo token.

### Bước 3. Config

Địa chỉ `https://<jenkins>/job/BSW/job/copy-ota/` thành:

```json
"jenkins": {
  "baseUrl": "https://<jenkins>",
  "path": "BSW/copy-ota",
  "params": { "source": "TEN_THAM_SO_LINK", "destination": "TEN_THAM_SO_DICH" }
}
```

```
JENKINS_USER=<tài khoản dùng chung>
JENKINS_TOKEN=<API token>
```

### Bước 4. Kiểm tra máy agent

Copy chạy trên máy agent của Jenkins, không phải trên server của tool:

- [ ] Agent tải được link output (Azure).
- [ ] Agent nhìn thấy và ghi được thư mục đích.
- [ ] Link output có thời hạn đủ dài. Link hết hạn thì phải build lại.
- [ ] Link có chữ ký (`sig=`) sẽ **hiện trong tham số của build**, ai xem được job đều tải được file. Hỏi bảo mật có chấp nhận không.

### Bước 5. Bật và thử

`npm run check`, dòng `Jenkins job` phải là `OK`. Thêm `"jenkins"` vào `widgets`, khởi động lại, copy vào thư mục thử. Bảng lỗi nằm trong ADAPTING.md mục 3.

## 6. Câu hỏi gửi đi trước

**IT, tài khoản**
1. Đăng nhập nội bộ dùng gì (Entra ID, LDAP, Okta...)? Có sẵn reverse proxy SSO không? Nó gửi ID trong header nào?
2. Xin được danh sách ID, tên, tài khoản GitHub của 7 người trong team INT bằng cách nào? Khi có người nghỉ việc thì cập nhật ra sao?
3. Xin tài khoản dùng chung cho GitHub, Jira, Jenkins cần thủ tục gì? Token được sống tối đa bao lâu?
4. Server có ra được GitHub, Jira, Jenkins không? Có proxy hay chứng chỉ nội bộ không?

**Người quản trị GitHub**
1. github.com, Enterprise Cloud hay Enterprise Server?
2. Organization có cho dùng fine-grained token và deploy key không, ai duyệt?
3. Có ruleset nào cho branch, tag, hoặc bắt buộc commit có chữ ký không? Tool hiện **không ký commit**.
4. Repo BSW có submodule hoặc LFS không, dung lượng bao nhiêu?

**Người quản trị Jira**
1. Cloud hay Data Center, phiên bản nào? Personal Access Token có được bật không?
2. Jira nối với GitHub bằng gì? Tài khoản dùng chung có View Development Tools không?

**Người giữ Jenkins**
1. Đường dẫn pipeline, tên tham số, tham số bắt buộc?
2. Agent nào chạy job, có vào được Azure và thư mục đích không?
3. Thêm được danh sách thư mục cho phép và `TRIGGERED_BY` không?

## 7. Khi có sự cố

| Tình huống | Làm ngay |
|---|---|
| Push nhầm branch hoặc tag | Xóa bằng tay trên GitHub. Tool không sửa branch cũ nên code khác không bị ảnh hưởng |
| Chạy nhầm build hoặc copy | Hủy trên trang GitHub Actions hoặc Jenkins. Nút Stop của chuỗi chỉ chặn bước sau |
| Nghi lộ token | Thu hồi token ở hệ thống đó, tắt tool, tạo token mới |
| Tool hỏng | Tắt service, làm tay như trước. Tool không giữ dữ liệu nào mà chỉ nó mới có, ngoài lịch nghỉ và danh sách máy |
| Bản mới bị lỗi | Quay lại commit trước rồi khởi động lại. `data/` và config không đổi |

Trong suốt giai đoạn 8, **luôn giữ quy trình làm tay chạy được**.

## 8. Đã chắc chắn tới đâu

- **Đã chạy thật trên bản mẫu:** đọc ticket Jira Cloud, push branch và tag cùng lúc, Jira nhận commit, chạy GitHub Actions, copy bằng Jenkins thật.
- **Đã thử với dữ liệu giả:** bật dần từng widget như giai đoạn 2, 3 và 5.
- **Chưa thử:** chuỗi 3 bước tự động trên hệ thống thật, GitHub Enterprise Server, Jira Data Center, Azure Blob, repo có submodule hoặc LFS.
- **Chưa làm:** toàn bộ đăng nhập, vai trò và bảng ID ở giai đoạn 7.
