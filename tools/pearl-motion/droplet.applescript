-- install.zsh supplies the workflow property when compiling each application.
on run
    if workflow is "render" then
        set picked to choose file with prompt "Choose a saved Pearl Motion .blend to render"
        my processItems({picked})
    else
        set picked to choose folder with prompt "Choose a folder of PNG exports"
        my processItems({picked})
    end if
end run

on open droppedItems
    my processItems(droppedItems)
end open

on processItems(itemsToUse)
    set bundlePath to POSIX path of (path to me)
    set kitPath to do shell script "/usr/bin/dirname " & quoted form of bundlePath
    set cmd to "/bin/zsh " & quoted form of (kitPath & "/Support/shot.zsh") & " " & workflow
    repeat with anItem in itemsToUse
        set cmd to cmd & " " & quoted form of (POSIX path of anItem)
    end repeat
    try
        if workflow is "render" then display notification "Rendering 180 frames. The movie will open when ready." with title "Pearl Motion"
        with timeout of 7200 seconds
            set resultPath to do shell script cmd
        end timeout
        if workflow is "render" then
            do shell script "/usr/bin/open " & quoted form of resultPath
        else
            do shell script "/usr/bin/open -n -a /Applications/Blender.app " & quoted form of resultPath
        end if
    on error reason number code
        if code is not -128 then display alert "Pearl Motion" message reason as critical
    end try
end processItems
