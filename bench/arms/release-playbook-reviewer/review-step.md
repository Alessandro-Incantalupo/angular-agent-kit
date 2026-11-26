## 7. Review before you hand over

Call the `release-reviewer` agent (Agent tool) with the last tag, the new version and the path of the release rules. It checks the release on its own and changes nothing. Fix every finding it reports, then call it again. Hand over only when it reports no findings; after three calls with findings, hand over and list what is left.

**Check:** the reviewer's last report says `No findings`.
