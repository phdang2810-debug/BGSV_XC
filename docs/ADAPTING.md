# Đưa tool vào dự án thật

Hướng dẫn chuyển từ repo mẫu này sang hệ thống của công ty. Phần lớn chỉ cần sửa **một file config**, không phải sửa code.
Mục 4 liệt kê những chỗ có thể phải sửa code. Thứ tự làm từng giai đoạn và cách dùng ID nhân viên nằm trong [MIGRATION.md](MIGRATION.md).

**Hai nguyên tắc:**

- Chỉ đi một chiều: mang tool vào công ty, **không đưa code, tên, link, ticket hay token của công ty ra repo này**. Repo này công khai.
- Tool không nằm trong repo BSW. Nó tự clone repo đó vào `data/workspaces/` và push branch, tag lên.

## 1. Hỏi trước khi bắt đầu

| Cần biết | Hỏi ai | Dùng cho |
|---|---|---|
| Có được chạy tool nội bộ này không, chạy trên server nào | Quản lý, IT | Mục 2 |
| GitHub là github.com hay GitHub Enterprise Server | IT | `github.baseUrl` |
| Tên 2 workflow, chúng có `workflow_dispatch` không, có input bắt buộc không | Người giữ GitHub Actions | `targets` |
| Một log build thật (đọc tại công ty) | Bạn tự lấy | `outputLinkPattern` |
| Tên file, tên trường F195 và tag, dòng đường dẫn BSW có đúng như mục 3 không | Bạn tự xem trong repo | `integration` |
| Jira là Cloud hay Server/Data Center, đã nối với GitHub chưa | Người quản trị Jira | `jira` |
| Đường dẫn job Jenkins và tên 2 tham số của nó | Người giữ Jenkins | `jenkins` |
| Tài khoản dùng chung (service account) cho GitHub, Jira, Jenkins | IT | Token ở mục 3 |

## 2. Mang code vào công ty

1. Tải repo này dạng ZIP (Code > Download ZIP) rồi tạo repo **private** mới ở công ty. Cách này không kéo theo lịch sử commit.
2. **Xóa ngay, trước lần push đầu tiên:**
   - `.github/workflows/pages.yaml`: nó đưa trang web lên GitHub Pages, có thể thành công khai.
   - `.github/workflows/real-jenkins.yaml`, `.github/workflows/record-clip.yaml`, `tools/clip/` và `.devcontainer/`: chỉ dùng cho repo mẫu.
3. Server cần Node.js 20.12 trở lên và git, truy cập được GitHub, Jira, Jenkins. Không cần cài thêm package.
4. Chạy `npm test` và `npm run dev`. Bản này dùng dữ liệu giả nên an toàn, chỉ để chắc tool chạy được trên server đó.

`tools/jenkins/`, `demo/sample-repo/`, `tools/setup/github.js` và `tools/setup/jira.js` chỉ để dựng hệ thống mẫu. **Đừng chạy chúng ở công ty**: hai
script trong `tools/setup/` tạo PR và ticket mẫu. `npm run setup` cũng chỉ dành cho hệ thống mẫu với Jira Cloud, nên ở công ty hãy tạo
config bằng tay như mục 3.

## 3. Cấu hình

Tạo `config/config.local.json`. File này và `.env` không bao giờ được commit.

**Mỗi mục lớn thay toàn bộ mục cùng tên** trong `config/config.sample.json`. Đã viết `integration` thì phải viết đủ các dòng con của nó.

```json
{
  "contact": { "name": "Tên người phụ trách", "email": "", "chatUrl": "" },
  "repo": {
    "owner": "TEN-ORG",
    "name": "TEN-REPO",
    "webUrl": "https://github.com/TEN-ORG/TEN-REPO",
    "cloneUrl": "git@github.com:TEN-ORG/TEN-REPO.git"
  },
  "targets": { "KmsOn": "byd.yaml", "KmsOff": "OTA.yaml" },
  "outputLinkPattern": "https://[\\w-]+\\.blob\\.core\\.windows\\.net/[^\\s\"'<>]+",
  "integration": {
    "configDir": "byd",
    "configPrefix": "PHAN_DAU_TEN_FILE_TRUOC_TEN_MODEL",
    "tagField": "TEN_TRUONG_TAG",
    "tagLength": 18,
    "f195Field": "TEN_TRUONG_F195",
    "pathScript": "TEN_SCRIPT.sh",
    "pathVariable": "TEN_BIEN_DUONG_DAN",
    "gitUser": { "name": "SW INT Tool", "email": "EMAIL-SERVICE-ACCOUNT" }
  },
  "github": { "baseUrl": "https://api.github.com" },
  "jira": {
    "baseUrl": "https://JIRA-CONG-TY",
    "searchPath": "/rest/api/2/search",
    "jql": "project = KEY ORDER BY updated DESC"
  },
  "jenkins": {
    "baseUrl": "https://JENKINS-CONG-TY",
    "path": "TEN-FOLDER/TEN-JOB",
    "params": { "source": "TEN_THAM_SO_LINK", "destination": "TEN_THAM_SO_DICH" }
  },
  "team": { "seed": ["Họ Và Tên 1", "Họ Và Tên 2"] },
  "machines": { "seed": [{ "name": "build-01", "address": "10.0.0.1", "type": "Build" }] }
}
```

| Mục | Cần chú ý |
|---|---|
| `integration` | Repo mẫu dùng tên giả (`sample_params.model_*.json`, `SAMPLE_TAG_NAME`, `SAMPLE_F195`, `create_image.sh`, `BSW_PATH`). Điền tên thật **chỉ trong `config.local.json` ở công ty** |
| `repo.cloneUrl` | Git dùng quyền có sẵn trên server (SSH key hoặc credential helper), không dùng `GITHUB_TOKEN`. Tài khoản đó cần quyền push branch và tag |
| `github.baseUrl` | GitHub Enterprise Server: `https://<host>/api/v3` |
| `targets` | Tên hiện trên trang và file workflow. File phải có trên default branch, và trên branch được build |
| `outputLinkPattern` | Regex tìm link output trong log. Trong JSON phải viết `\\` thay cho `\` |
| `integration.configDir` | Chỉ sửa các file nằm trong thư mục tên này |
| `integration.configPrefix` | Tag được ghi vào mọi file `<prefix>*.json`. F195 chỉ ghi vào file của model: `<prefix>s8ev.value.json` hoặc `<prefix>s8ev.json` |
| `integration.tagLength` | Độ dài của tag trong file, **tính cả 2 dấu ngoặc kép**. 18 nghĩa là tên tag cộng khoảng trắng phía sau luôn đủ 16 ký tự. Tên dài hơn 16 thì tool báo lỗi và không chạy |
| `integration.gitUser` | Bỏ dòng này nếu muốn dùng tên git có sẵn trên server |
| `jira.searchPath` | Server/Data Center: `/rest/api/2/search`. Cloud: `/rest/api/2/search/jql` |
| `team.seed`, `machines.seed` | Chỉ dùng cho lần chạy đầu. Sau đó sửa ngay trên trang |

Token đặt trong `.env`:

```
GITHUB_TOKEN=
JIRA_TOKEN=
JENKINS_USER=
JENKINS_TOKEN=
```

- `GITHUB_TOKEN`: chỉ cho repo BSW, quyền Actions (đọc và ghi), Contents (đọc), Pull requests (đọc).
- `JIRA_TOKEN`: Server/Data Center dùng personal access token. Jira Cloud thì thêm dòng `JIRA_USER=` là email của tài khoản.
- `JENKINS_USER`, `JENKINS_TOKEN`: API token của Jenkins, quyền Read và Build trên job đó.

Nếu công ty dùng chứng chỉ nội bộ, đặt biến `NODE_EXTRA_CA_CERTS=/đường/dẫn/ca.pem` **trước khi** chạy tool, vì đặt trong `.env`
không có tác dụng. Nếu phải đi qua proxy, đặt thêm `NODE_USE_ENV_PROXY=1` (cần Node 22.21 hoặc 24 trở lên) cùng `HTTPS_PROXY`.

### Jenkins: từ giả lập sang Jenkins của công ty

Tool gọi Jenkins giả lập và Jenkins thật bằng cùng một API, nên khi chuyển **chỉ đổi config, không sửa code**.

| | Đang giả lập | Jenkins công ty |
|---|---|---|
| Chạy bằng | `npm run dev`, hoặc `npm run mock-jenkins` khi GitHub và Jira đã là thật | Server có sẵn của công ty, không cần cài gì thêm |
| Địa chỉ | `http://127.0.0.1:4002` | `jenkins.baseUrl` |
| Pipeline | `sample-folder/copy-output` | `jenkins.path` |
| Tham số | `SOURCE_URL`, `DEST_PATH` | `jenkins.params` |
| Đăng nhập | Không có | `JENKINS_USER`, `JENKINS_TOKEN` trong `.env` |
| Kết quả | Chỉ hiện các stage và log, **không copy file** | Copy file thật |

**Bước 1. Lấy địa chỉ và đường dẫn.** Mở pipeline trên Jenkins công ty và nhìn thanh địa chỉ. Ví dụ
`https://jenkins.cong-ty.example/job/BSW/job/copy-ota/`:

- `baseUrl` là phần trước `/job/` đầu tiên: `https://jenkins.cong-ty.example`, không có `/` ở cuối. Nếu địa chỉ có thêm phần như
  `/jenkins` trước `/job/` thì giữ lại.
- `path` là các tên sau mỗi `/job/`, nối bằng `/`: `BSW/copy-ota`. Tên có dấu cách thì viết dấu cách, không viết `%20`.

**Bước 2. Lấy tên tham số.** Bấm **Build with Parameters** trên pipeline. Cần một tham số nhận link output và một tham số nhận
đường dẫn đích. Chép đúng tên, có phân biệt hoa thường. Không thấy nút này nghĩa là pipeline chưa khai báo tham số, hoặc
Jenkinsfile vừa sửa chưa chạy lần nào.

**Bước 3. Tạo token.** Đăng nhập Jenkins bằng tài khoản dùng chung, mở trang cấu hình của tài khoản đó (mục Security), tạo API Token.
Tài khoản cần quyền Overall/Read, Job/Read và Job/Build. Dùng API token, đừng dùng mật khẩu: với mật khẩu Jenkins đòi thêm mã CSRF.

**Bước 4. Khai báo.** Trong `config/config.local.json`:

```json
"jenkins": {
  "baseUrl": "https://jenkins.cong-ty.example",
  "path": "BSW/copy-ota",
  "params": { "source": "TEN_THAM_SO_LINK", "destination": "TEN_THAM_SO_DICH" }
}
```

Trong `.env`:

```
JENKINS_USER=ten-tai-khoan
JENKINS_TOKEN=token-vua-tao
```

**Bước 5. Kiểm tra.** Tắt `npm run mock-jenkins`, chạy `npm run check`. Dòng `Jenkins job` phải là `OK`. Lệnh này chỉ đọc, không chạy pipeline.
Khởi động lại tool, mở Jenkins Copy và bấm link **Open ... in Jenkins** ở cuối để chắc là đúng pipeline. Lần chạy đầu tiên dùng một thư mục đích để thử.

Nhờ người giữ Jenkins xác nhận thêm:

- Server chạy tool vào được Jenkins, và máy agent của Jenkins tải được link output (Azure).
- Đường dẫn đích là đường dẫn **nhìn từ máy agent**, không phải từ máy của bạn, và tài khoản chạy agent ghi được vào đó.
- Pipeline có tham số bắt buộc nào khác không. Hiện tool chỉ gửi 2 tham số trên.

| Lỗi ở Jenkins | Nguyên nhân thường gặp |
|---|---|
| `401` | Sai user hoặc token |
| `403` | Thiếu quyền Job/Build, hoặc đang dùng mật khẩu thay cho API token |
| `404` | Sai `path`, hoặc tài khoản không được phép thấy pipeline |
| `400` hoặc `500` khi bấm Run copy | Pipeline chưa khai báo tham số |
| Copy chạy nhưng tham số trống | Sai tên trong `params` |

Muốn quay lại giả lập: xóa mục `jenkins` khỏi `config.local.json`, xóa `JENKINS_TOKEN`, rồi chạy `npm run mock-jenkins`.

## 4. Chỗ có thể phải sửa code

| Nếu ở công ty | Tool hiện tại | Sửa ở |
|---|---|---|
| Workflow cần input khi chạy | Chỉ gửi tên branch | `dispatch` trong `src/server/github.js` |
| F195 trong file không phải số thập phân | Ghi `[102, 119, 136]`. Ticket có `0x66` thì được đổi sang thập phân | `parseF195` trong `src/widgets/integration/input.js` |
| Tên model trong ticket khác tên file | Không phân biệt hoa thường: `S8EV` khớp file `..byd_s8ev.value.json`, nhưng `S6HC` thì không | `src/widgets/integration/edits.js` |
| File config không phải JSON, hoặc dòng đường dẫn không có dạng `export BSW_PATH="..."` | Chỉ sửa được hai dạng này | `src/widgets/integration/edits.js` |
| Muốn nội dung commit khác | `TNR-101 SW INT trigger auto for <tag>`. **Giữ mã ticket trong đó**, Jira cần nó để nối commit | `message` trong `src/widgets/integration/flow.js` |
| Mô tả ticket viết kiểu khác | Đọc các bảng (Internal SW version, F195 theo model, Component/Branch/Tag, PR), dòng `Tên: giá trị`, và đoán với ticket viết tự do | `src/widgets/integration/description.js` |
| Jira chưa nối với GitHub | Tìm branch qua commit mà Jira đã nối với ticket | `src/server/ticket-branches.js`, ví dụ lấy thẳng dòng `Release branch` trong ticket |
| Log che link thành `***` | Không đọc được link | Sửa workflow để in link không có chữ ký, hoặc `src/widgets/jenkins/output-links.js` |
| Pipeline Jenkins cần thêm tham số bắt buộc | Chỉ gửi link và đường dẫn đích | `startCopy` trong `src/widgets/jenkins/server.js` |
| Đổi tên KmsOn/KmsOff | Tên trên nút lấy từ `targets`, nhưng chữ trong Help vẫn là tên cũ | Tìm `KmsOn` trong `src/web/` và `src/widgets/` |

`tools/jenkins/copy-output.Jenkinsfile` là pipeline mẫu. Nếu công ty đã có pipeline copy thì **giữ nguyên pipeline đó**, chỉ cần khai
báo đường dẫn và tên tham số ở mục 3.

RADAR đang để trống. Cách thêm widget mới nằm trong [hướng dẫn](GUIDE.md#structure).

## 5. Chạy thử theo thứ tự an toàn

Mỗi bước đạt rồi mới sang bước sau.

1. `npm run check`: chỉ đọc, không thay đổi gì. Mọi dòng phải là `OK`.
2. `npm start`, mở TnR Tickets và bấm **Use this ticket** với vài ticket thật. So form với ticket.
3. Bấm **Check** ở bước 1. Đây là chạy thử, **không push**. Đọc kỹ phần diff của tag, F195 và đường dẫn BSW trong console.
4. Trước khi push, hỏi team: **push tag mới có tự kích hoạt workflow nào khác không?**
5. Chạy thật bước 1 với một ticket thử, tên branch và tag dễ nhận ra. Xong thì xem trên GitHub đã có **cả branch lẫn tag** chưa, và Jira đã hiện commit chưa.
6. Chạy bước 2, rồi bước 3 với một **thư mục đích để thử**.
7. Cuối cùng mới dùng **Run all 3 steps**.

Dọn branch và tag thử bằng tay trên GitHub, tool không tự xóa.

## 6. Trước khi cho cả team dùng

- **Tool chưa có đăng nhập.** Ai mở được trang là push code và chạy job được bằng quyền của server. Mặc định nó chỉ nghe ở
  `127.0.0.1`. Hãy đặt một reverse proxy có đăng nhập của công ty (SSO) và HTTPS ở phía trước, rồi thêm tên miền vào
  `allowedHosts`: `"allowedHosts": ["tool.cong-ty.example"]`.
- Chạy tool như một service để nó tự bật lại cùng server. Chỉ chạy **một bản**, để cả team thấy cùng một dữ liệu.
- Sao lưu `data/team.json` và `data/machines.json`. `data/logs/` chứa diff code và không tự xóa, nên cần giới hạn người đọc được.
- Tắt tool giữa chừng thì chuỗi tự động dừng, phải bấm chạy tiếp bước sau bằng tay.

## 7. Lỗi thường gặp

| Thông báo | Nguyên nhân thường gặp |
|---|---|
| `refused access (401)` hoặc `(403)` | Token sai, hết hạn hoặc thiếu quyền |
| `Could not connect to ...` | Sai địa chỉ, bị chặn mạng, thiếu proxy hoặc chứng chỉ nội bộ |
| `git clone failed` | Server chưa có SSH key hoặc credential cho repo |
| `git push failed` | Thiếu quyền push hoặc branch protection. GitHub chưa thay đổi gì |
| `has no commits linked to this repo yet` | Jira chưa nối repo, chưa kịp đồng bộ, hoặc commit không ghi mã ticket |
| `No branch has a latest commit that belongs to ...` | Có người push thêm commit không ghi mã ticket lên branch |
| `... has no tag yet` | Commit mới nhất của branch chưa có tag, thường do có người push thêm commit. Bước 2 chỉ chạy khi có tag |
| `Expected exactly 1 ... with F195` | Tên model sai, hoặc F195 không có trường F195 dạng `[..]` |
| `Add ... to allowedHosts` | Tên miền chưa có trong config |

## Đã kiểm chứng tới đâu

- **Đã chạy với hệ thống thật của bản mẫu:** push branch và tag của bước 1, đọc PR và branch trên GitHub, 2 workflow, pipeline Jenkins copy một file thật, tạo và
  đọc ticket trên Jira Cloud, từ ticket tìm ra branch qua commit mà Jira đã nối.
- **Chưa chạy thật:** chuỗi tự động **Run all 3 steps** (từng bước bấm riêng thì đã chạy).
- **Chưa thử:** GitHub Enterprise Server, Jira Server/Data Center, Azure Blob, reverse proxy và SSO.
