// Sample pipeline for widget 3: downloads the GitHub Actions output and copies it to the destination path.
pipeline {
  agent any
  parameters {
    string(name: 'SOURCE_URL', description: 'Output link')
    string(name: 'DEST_PATH', description: 'Destination path')
  }
  stages {
    stage('Validate') {
      steps {
        script {
          if (!params.SOURCE_URL?.trim() || !params.DEST_PATH?.trim()) error 'SOURCE_URL or DEST_PATH is missing'
        }
      }
    }
    // Single quotes: the shell reads the environment variables, so parameters cannot inject commands.
    // If Azure Blob does not allow direct downloads, replace curl with az storage blob download.
    stage('Download') {
      steps {
        sh '''
          set +x # keeps the token out of the log
          path="${SOURCE_URL%%[?]*}"
          name="${path##*/}"
          mkdir -p out
          case "$SOURCE_URL" in
            https://api.github.com/repos/*/releases/assets/*)
              # Output of the sample workflows without Azure: a release file, with its name in the link.
              name="${SOURCE_URL##*[?&]name=}"
              name="${name%%&*}"
              name="${name##*/}"
              curl -fsSL -o "out/$name" -H 'Accept: application/octet-stream' ${OUTPUT_TOKEN:+-H "Authorization: Bearer $OUTPUT_TOKEN"} "$SOURCE_URL" ;;
            *) curl -fsSL -o "out/$name" "$SOURCE_URL" ;;
          esac
          ls -l out
        '''
      }
    }
    stage('Copy') { steps { sh 'mkdir -p -- "$DEST_PATH" && cp -- out/* "$DEST_PATH/"' } }
    stage('Verify') { steps { sh 'for f in out/*; do cmp -- "$f" "$DEST_PATH/${f##*/}"; done; ls -l -- "$DEST_PATH"' } }
  }
  post { always { deleteDir() } }
}
