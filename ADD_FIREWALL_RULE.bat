@echo off
echo Adding firewall rule for VyaySetu (port 3001)...
netsh advfirewall firewall add rule name="VyaySetu" dir=in action=allow protocol=TCP localport=3001
echo.
echo Done! Now try: http://172.16.24.218:3001
pause
