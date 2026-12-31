# A real Jenkins for trying the tool. Not for production.
FROM jenkins/jenkins:lts-jdk21
RUN jenkins-plugin-cli --plugins workflow-aggregator cloudbees-folder
COPY setup.groovy /usr/share/jenkins/ref/init.groovy.d/setup.groovy.override
COPY copy-output.Jenkinsfile /usr/share/jenkins/ref/copy-output.Jenkinsfile.override
# Destination paths under /mnt/share work without a mounted folder too.
USER root
RUN mkdir -p /mnt/share && chown jenkins:jenkins /mnt/share
USER jenkins
ENV JAVA_OPTS="-Djenkins.install.runSetupWizard=false -XX:MaxRAMPercentage=50 -XX:+UseSerialGC"
